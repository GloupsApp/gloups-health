import { totalsFromEstimation, type Estimation, type MealType } from '@gloups/contracts';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { Array as Arr, Effect, Layer } from 'effect';
import { alreadyLogged, isDuplicateSend, twinMeal } from './analysis/persist';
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
      db.transaction((tx) => insertMeal(tx, mealValues(userId, meal), [...lines] as never)).pipe(
        Effect.map(toDomainMeal),
        Effect.catchIf(isDuplicateSend, () => twinMeal(db, userId, meal.requestId)),
        Effect.orDie,
      );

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
              .values(Arr.map(lines, (line) => ({ ...line, mealId })) as never)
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
            requireRow(rows[0]);
            if (lines.length > 0 && fields.length > 0) {
              // One statement for the whole meal, however many lines it holds.
              const columns = Arr.map(fields, (field) => tables.mealItem[field]);
              const names = sql.join(
                Arr.map(columns, (column) => sql.identifier(column.name)),
                sql`, `,
              );
              const values = sql.join(
                Arr.map(
                  lines,
                  (line) =>
                    sql`(${line.id}, ${sql.join(
                      Arr.map(fields, (field, index) => sql`${line[field]}::${sql.raw(columns[index].getSQLType())}`),
                      sql`, `,
                    )})`,
                ),
                sql`, `,
              );
              const written = yield* tx.execute<{ id: string }>(
                sql`update ${tables.mealItem} set ${sql.join(
                  Arr.map(columns, (column) => sql`${sql.identifier(column.name)} = v.${sql.identifier(column.name)}`),
                  sql`, `,
                )} from (values ${values}) as v(id, ${names}) where ${and(
                  sql`${tables.mealItem.id} = v.id`,
                  eq(tables.mealItem.mealId, mealId),
                )} returning ${tables.mealItem.id}`,
                'objects',
              );
              if (written.length !== lines.length) return yield* Effect.die(new Error('A line left the meal'));
            }
            // Read back whole, photos included, so the answer shows the plate it was taken from.
            const row = yield* tx.query.meal.findFirst({
              where: { id: mealId },
              with: { items: true, photos: true },
            });
            return toDomainMeal(requireRow(row));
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
              Arr.map(estimation.items, (item, position) => ({ ...item, position })),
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
