import { totalsFromEstimation, type Estimation, type MealType } from '@gloups/contracts';
import { eq, inArray } from 'drizzle-orm';
import { Effect, Layer } from 'effect';
import { alreadyLogged } from './analysis/persist';
import { Database } from '../../db/database';
import { requireRow } from '../../db/rows';
import * as tables from '../../db/schema';
import type { UserId } from '../../shared/domain/user-id';
import {
  MealRecords,
  type LineValues,
  type MealTotals,
  type NewLine,
  type NewMeal,
} from '../application/meal-records';
import { FREQUENT_LOOKBACK, toDomainMeal, type StoredLine } from '../domain/meal';
import { insertMeal, updateMeal } from './meal-records';
import { placeInSlot, zoneOf } from './meal-slot';

type MealTypeRow = 'breakfast' | 'lunch' | 'dinner' | 'snack';
type MealRow = typeof tables.meal.$inferInsert;

function mealValues(userId: UserId, meal: NewMeal): MealRow {
  return {
    ...meal,
    userId,
    mealType: meal.mealType as MealTypeRow,
    source: meal.source as MealRow['source'],
    status: 'analyzed',
  };
}

export const mealRecordsLayer = Layer.effect(
  MealRecords,
  Effect.gen(function* () {
    const db = yield* Database;

    const find = (userId: UserId, mealId: string) =>
      db.query.meal
        .findFirst({ where: { id: mealId, userId }, with: { items: true, photos: true } })
        .pipe(Effect.orDie);

    const recent = (userId: UserId, mealType?: MealType) =>
      db.query.meal
        .findMany({
          where: { userId, status: 'analyzed', ...(mealType === undefined ? {} : { mealType }) },
          orderBy: { eatenAt: 'desc' },
          limit: FREQUENT_LOOKBACK,
          columns: { id: true, title: true, totalKcal: true, eatenAt: true },
        })
        .pipe(Effect.orDie);

    const photoKey = (userId: UserId, mealId: string, photoId?: string) =>
      db.query.meal
        .findFirst({
          where: { id: mealId, userId },
          columns: { id: true },
          with: {
            photos: {
              ...(photoId === undefined ? {} : { where: { id: photoId } }),
              orderBy: { position: 'asc' },
              limit: 1,
              columns: { key: true },
            },
          },
        })
        .pipe(
          Effect.map((meal) => (meal === undefined ? undefined : (meal.photos.at(0)?.key ?? null))),
          Effect.orDie,
        );

    const remove = (mealId: string) =>
      db
        .delete(tables.meal)
        .where(eq(tables.meal.id, mealId))
        .returning()
        .pipe(
          Effect.map((rows) => void requireRow(rows[0])),
          Effect.orDie,
        );

    const insert = (userId: UserId, meal: NewMeal, lines: readonly NewLine[]) =>
      db
        .transaction((tx) => insertMeal(tx, mealValues(userId, meal), [...lines] as never))
        .pipe(Effect.map(toDomainMeal), Effect.orDie);

    const update = (mealId: string, patch: { title?: string; eatenAt?: Date; mealType?: string }) =>
      db
        .transaction((tx) =>
          updateMeal(tx, mealId, {
            title: patch.title,
            eatenAt: patch.eatenAt,
            mealType: patch.mealType as MealTypeRow | undefined,
          }),
        )
        .pipe(Effect.map(toDomainMeal), Effect.orDie);

    const changeLine = (mealId: string, itemId: string, line: Partial<LineValues>, totals: MealTotals) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            const rows = yield* tx
              .update(tables.mealItem)
              .set(line as never)
              .where(eq(tables.mealItem.id, itemId))
              .returning();
            requireRow(rows[0]);
            return yield* updateMeal(tx, mealId, totals);
          }),
        )
        .pipe(Effect.map(toDomainMeal), Effect.orDie);

    const addLines = (mealId: string, lines: readonly NewLine[], totals: MealTotals) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            yield* tx
              .insert(tables.mealItem)
              .values(lines.map((line) => ({ ...line, mealId })) as never)
              .returning();
            return yield* updateMeal(tx, mealId, totals);
          }),
        )
        .pipe(Effect.map(toDomainMeal), Effect.orDie);

    const removeLines = (mealId: string, itemIds: readonly string[], totals: MealTotals) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            yield* tx
              .delete(tables.mealItem)
              .where(inArray(tables.mealItem.id, [...itemIds]))
              .returning();
            return yield* updateMeal(tx, mealId, totals);
          }),
        )
        .pipe(Effect.map(toDomainMeal), Effect.orDie);

    const settleHidden = (mealId: string, itemIds: readonly string[]) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            yield* tx
              .update(tables.mealItem)
              .set({ hidden: false })
              .where(inArray(tables.mealItem.id, [...itemIds]))
              .returning();
            const row = yield* tx.query.meal.findFirst({
              where: { id: mealId },
              with: { items: true, photos: true },
            });
            return requireRow(row);
          }),
        )
        .pipe(Effect.map(toDomainMeal), Effect.orDie);

    const split = (
      userId: UserId,
      mealId: string,
      itemIds: readonly string[],
      kept: MealTotals,
      taken: NewMeal,
      lines: readonly NewLine[],
    ) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            yield* tx
              .delete(tables.mealItem)
              .where(inArray(tables.mealItem.id, [...itemIds]))
              .returning();
            const left = yield* updateMeal(tx, mealId, kept);
            const made = yield* insertMeal(tx, mealValues(userId, taken), [...lines] as never);
            return { left: toDomainMeal(left), taken: toDomainMeal(made) };
          }),
        )
        .pipe(Effect.orDie);

    const rewrite = (
      mealId: string,
      patch: MealTotals & { scaleFactor?: number; eatenShare?: number },
      lines: readonly StoredLine[],
      fields: readonly (keyof LineValues)[],
    ) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            const rows = yield* tx
              .update(tables.meal)
              .set(patch)
              .where(eq(tables.meal.id, mealId))
              .returning();
            const updated = requireRow(rows[0]);
            for (const line of lines) {
              const set = Object.fromEntries(fields.map((field) => [field, line[field]]));
              const written = yield* tx
                .update(tables.mealItem)
                .set(set)
                .where(eq(tables.mealItem.id, line.id))
                .returning();
              requireRow(written[0]);
            }
            return toDomainMeal({ ...updated, items: [...lines] });
          }),
        )
        .pipe(Effect.orDie);

    const replaceEstimation = (userId: UserId, mealId: string, text: string, estimation: Estimation) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            yield* tx.insert(tables.correction).values({ userId, mealId, text });
            yield* tx.delete(tables.mealItem).where(eq(tables.mealItem.mealId, mealId));
            return yield* updateMeal(
              tx,
              mealId,
              {
                ...totalsFromEstimation(estimation),
                title: estimation.title,
                mealType: estimation.mealType as MealTypeRow,
              },
              estimation.items.map((item, position) => ({ ...item, position })),
            );
          }),
        )
        .pipe(Effect.map(toDomainMeal), Effect.orDie);

    const noteCorrection = (userId: UserId, mealId: string, text: string) =>
      db
        .insert(tables.correction)
        .values({ userId, mealId, text })
        .returning()
        .pipe(
          Effect.map((rows) => void requireRow(rows[0])),
          Effect.orDie,
        );

    const notePortionFix = (
      userId: UserId,
      source: string,
      item: { name: string; unit: string; quantity: number; kcal: number },
      realQuantity: number,
      realKcal: number,
    ) =>
      db
        .insert(tables.portionFix)
        .values({
          userId,
          source: source as MealRow['source'],
          name: item.name,
          unit: item.unit,
          saidQuantity: item.quantity,
          realQuantity,
          saidKcal: item.kcal,
          realKcal,
        })
        .pipe(Effect.asVoid, Effect.orDie);

    return MealRecords.of({
      alreadyLogged: (userId, requestId) => alreadyLogged(db, userId, requestId).pipe(Effect.orDie),
      timeZone: (userId) => zoneOf(db, userId).pipe(Effect.orDie),
      recent,
      find,
      photoKey,
      remove,
      place: (userId: UserId, mealType: MealType, loggedAt: Date) =>
        placeInSlot(db, userId, mealType, loggedAt).pipe(Effect.orDie),
      insert,
      update,
      changeLine,
      addLines,
      removeLines,
      settleHidden,
      split,
      rewrite,
      replaceEstimation,
      noteCorrection,
      notePortionFix,
    });
  }),
);
