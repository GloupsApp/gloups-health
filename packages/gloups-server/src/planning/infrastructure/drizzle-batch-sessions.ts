import {
  batchAnswerSchema,
  batchBoxSchema,
  batchSlotSchema,
  type Batch,
  type BatchAnswer,
  parse,
  list,
  orElse,
} from '@gloups/contracts';
import { and, eq, isNull, ne, sql } from 'drizzle-orm';
import { Array as Arr, DateTime, Effect, Layer } from 'effect';
import { Database } from '../../db/database';
import { requireRow } from '../../db/rows';
import { batchCook, plannedMeal, shoppingItem } from '../../db/schema';
import type { UserId } from '../../shared/domain/user-id';
import { BatchSessions, type NewDraft } from '../application/batch-sessions';
import { boxContent, type BatchId, type BatchLine } from '../domain/batch';
import type { Language } from '../../shared/domain/language';
import { dateColumn } from './drizzle-planned-meals';

const boxesSchema = list(batchBoxSchema);

function toBatch(row: {
  id: string;
  cookDate: Date;
  minutes: number;
  people: number;
  plan: unknown;
  boxes: unknown;
  confirmed: boolean;
  inBox: boolean;
}): Batch {
  return {
    ...parse(batchAnswerSchema, row.plan),
    id: row.id,
    cookDate: DateTime.formatIsoDateUtc(DateTime.fromDateUnsafe(row.cookDate)),
    minutes: row.minutes,
    people: row.people,
    boxes: parse(boxesSchema, row.boxes),
    confirmed: row.confirmed,
    inBox: row.inBox,
  };
}

/** Queries join `withPlanLock` through the Effect context; see `plannedMealsLayer`. */
export const batchSessionsLayer = Layer.effect(
  BatchSessions,
  Effect.gen(function* () {
    const db = yield* Database;

    const findDraft = (userId: UserId, id: BatchId) =>
      db.query.batchCook.findFirst({ where: { id, userId, confirmed: false } }).pipe(
        Effect.map((row) =>
          row === undefined
            ? undefined
            : { batch: toBatch(row), slots: parse(orElse(list(batchSlotSchema), []), row.slots) },
        ),
        Effect.orDie,
      );

    const latestDraft = (userId: UserId, since: Date) =>
      db.query.batchCook
        .findFirst({
          where: { userId, confirmed: false, createdAt: { gte: since } },
          orderBy: { createdAt: 'desc' },
        })
        .pipe(
          Effect.map((row) => (row === undefined ? null : toBatch(row))),
          Effect.orDie,
        );

    const latestConfirmed = (userId: UserId, since: Date) =>
      db.query.batchCook
        .findFirst({
          where: { userId, confirmed: true, cookDate: { gte: since } },
          orderBy: { createdAt: 'desc' },
        })
        .pipe(
          Effect.map((row) => (row === undefined ? null : toBatch(row))),
          Effect.orDie,
        );

    const replaceDrafts = (userId: UserId, draft: NewDraft) =>
      Effect.gen(function* () {
        yield* db
          .delete(batchCook)
          .where(and(eq(batchCook.userId, userId), eq(batchCook.confirmed, false)));
        const [row] = yield* db
          .insert(batchCook)
          .values({
            userId,
            cookDate: dateColumn(draft.cookDate),
            minutes: draft.minutes,
            people: draft.people,
            inBox: draft.inBox,
            slots: draft.slots,
            plan: draft.plan,
            boxes: draft.boxes,
          })
          .returning();
        return toBatch(requireRow(row));
      }).pipe(Effect.orDie);

    const updateDraft = (userId: UserId, id: BatchId, plan: BatchAnswer, boxes: Batch['boxes']) =>
      db
        .update(batchCook)
        .set({ plan, boxes })
        .where(and(eq(batchCook.id, id), eq(batchCook.userId, userId), eq(batchCook.confirmed, false)))
        .returning()
        .pipe(
          Effect.map(([row]) => (row === undefined ? undefined : toBatch(row))),
          Effect.orDie,
        );

    const lock = (userId: UserId, id: BatchId) =>
      db
        .select()
        .from(batchCook)
        .where(and(eq(batchCook.id, id), eq(batchCook.userId, userId)))
        .for('update')
        .pipe(
          Effect.map(([row]) => (row === undefined ? undefined : toBatch(row))),
          Effect.orDie,
        );

    const hold = (userId: UserId, id: BatchId) =>
      db
        .select({ id: batchCook.id })
        .from(batchCook)
        .where(and(eq(batchCook.id, id), eq(batchCook.userId, userId)))
        .for('update')
        .pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.orDie,
        );

    const placeBoxes = (userId: UserId, batch: Batch, language: Language) =>
      Effect.forEach(
        batch.boxes,
        (box) => {
          const key = {
            userId,
            date: dateColumn(box.date),
            mealType: box.mealType,
          };
          const values = boxContent(batch, box, language);
          return db
            .insert(plannedMeal)
            .values({ ...key, ...values })
            .onConflictDoUpdate({
              target: [plannedMeal.userId, plannedMeal.date, plannedMeal.mealType],
              set: values,
            });
        },
        { concurrency: 1, discard: true },
      ).pipe(Effect.orDie);

    const addLines = (userId: UserId, id: BatchId, lines: readonly BatchLine[]) =>
      db
        .insert(shoppingItem)
        .values(Arr.map(lines, (line) => ({ userId, batchId: id, ...line })))
        .pipe(Effect.asVoid, Effect.orDie);

    const joinLines = (userId: UserId, id: BatchId, lines: readonly BatchLine[]) =>
      Effect.forEach(
        lines,
        (line) =>
          db
            .update(shoppingItem)
            .set({ batchId: id, usedFor: line.usedFor })
            .where(
              and(
                eq(shoppingItem.userId, userId),
                eq(shoppingItem.checked, false),
                sql`lower(${shoppingItem.name}) = lower(${line.name})`,
              ),
            ),
        { concurrency: 1, discard: true },
      ).pipe(Effect.orDie);

    const confirm = (userId: UserId, id: BatchId) =>
      Effect.gen(function* () {
        yield* db.update(batchCook).set({ confirmed: true }).where(eq(batchCook.id, id));
        yield* db
          .delete(batchCook)
          .where(and(eq(batchCook.userId, userId), eq(batchCook.confirmed, false), ne(batchCook.id, id)));
      }).pipe(Effect.orDie);

    const remove = (userId: UserId, id: BatchId) =>
      Effect.gen(function* () {
        yield* db
          .delete(plannedMeal)
          .where(
            and(eq(plannedMeal.userId, userId), eq(plannedMeal.batchId, id), isNull(plannedMeal.doneMealId)),
          );
        yield* db.delete(batchCook).where(and(eq(batchCook.id, id), eq(batchCook.userId, userId)));
      }).pipe(Effect.orDie);

    return BatchSessions.of({
      findDraft,
      latestDraft,
      latestConfirmed,
      replaceDrafts,
      updateDraft,
      lock,
      hold,
      placeBoxes,
      addLines,
      joinLines,
      confirm,
      remove,
    });
  }),
);
