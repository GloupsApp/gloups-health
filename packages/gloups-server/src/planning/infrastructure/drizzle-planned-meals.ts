import type { MealType, PlannedMeal } from '@gloups/contracts';
import { plannedIngredientSchema, list, orElse, parse } from '@gloups/contracts';
import { and, between, eq, inArray, isNull, notExists, or } from 'drizzle-orm';
import { Array as Arr, DateTime, Effect, Layer, Schema } from 'effect';
import { SqlError } from 'effect/sql';
import { Database } from '../../db/database';
import { requireRow } from '../../db/rows';
import { batchCook, plannedMeal, shoppingItem } from '../../db/schema';
import type { UserId } from '../../shared/domain/user-id';
import { PlannedMeals } from '../application/planned-meals';
import type { PlannedMealId, Slot, SlotContent } from '../domain/planned-meal';
import { lockPlannedMeals } from './plan-lock';

type Row = {
  id: string;
  date: Date;
  mealType: string;
  title: string;
  totalKcal: number;
  proteinG: number;
  carbG: number;
  fatG: number;
  fiberG: number;
  minutes: number | null;
  ingredients: unknown;
  description: string | null;
  steps: unknown;
  doneMealId: string | null;
  batchId: string | null;
  note: string | null;
};

const ingredients = orElse(list(plannedIngredientSchema), []);
const steps = orElse(list(Schema.String), []);

function toDomain(row: Row): PlannedMeal {
  return {
    id: row.id,
    date: DateTime.formatIsoDateUtc(DateTime.fromDateUnsafe(row.date)),
    mealType: row.mealType as MealType,
    title: row.title,
    totalKcal: row.totalKcal,
    proteinG: row.proteinG,
    carbG: row.carbG,
    fatG: row.fatG,
    fiberG: row.fiberG,
    minutes: row.minutes,
    ingredients: parse(ingredients, row.ingredients),
    description: row.description,
    steps: parse(steps, row.steps),
    doneMealId: row.doneMealId,
    batchId: row.batchId,
    note: row.note,
  };
}

/** A Postgres date column holds midnight UTC, whatever the person's clock says. */
export function dateColumn(date: string): Date {
  return DateTime.toDateUtc(DateTime.makeUnsafe(`${date}T00:00:00.000Z`));
}

/**
 * The database's client carries the open transaction in the Effect context, so
 * these queries join `withPlanLock` without being handed a `tx`.
 */
export const plannedMealsLayer = Layer.effect(
  PlannedMeals,
  Effect.gen(function* () {
    const db = yield* Database;

    const list = (userId: UserId, from: string, to: string) =>
      db.query.plannedMeal
        .findMany({
          where: { userId, date: { gte: dateColumn(from), lte: dateColumn(to) } },
          orderBy: { date: 'asc', mealType: 'asc' },
        })
        .pipe(
          Effect.map(Arr.map(toDomain)),
          Effect.orDie,
        );

    const find = (userId: UserId, id: PlannedMealId) =>
      db.query.plannedMeal.findFirst({ where: { id, userId } }).pipe(
        Effect.map((row) => (row === undefined ? undefined : toDomain(row))),
        Effect.orDie,
      );

    const fillSlot = (userId: UserId, slot: Slot, content: SlotContent) =>
      Effect.gen(function* () {
        const key = {
          userId,
          date: dateColumn(slot.date),
          mealType: slot.mealType,
        };
        const previous = db
          .select({ id: plannedMeal.id })
          .from(plannedMeal)
          .where(
            and(
              eq(plannedMeal.userId, userId),
              eq(plannedMeal.date, key.date),
              eq(plannedMeal.mealType, key.mealType),
            ),
          );
        yield* db
          .delete(shoppingItem)
          .where(
            and(
              eq(shoppingItem.userId, userId),
              eq(shoppingItem.checked, false),
              inArray(shoppingItem.plannedMealId, previous),
            ),
          );

        const [saved] = yield* db
          .insert(plannedMeal)
          .values({ ...key, ...content })
          .onConflictDoUpdate({
            target: [plannedMeal.userId, plannedMeal.date, plannedMeal.mealType],
            set: content,
          })
          .returning();
        return toDomain(requireRow(saved));
      }).pipe(Effect.orDie);

    const clearUneaten = (userId: UserId, from: string, to: string) =>
      Effect.gen(function* () {
        const uneaten = and(
          eq(plannedMeal.userId, userId),
          isNull(plannedMeal.doneMealId),
          between(plannedMeal.date, dateColumn(from), dateColumn(to)),
        );
        const rows = yield* db
          .selectDistinct({ batchId: plannedMeal.batchId })
          .from(plannedMeal)
          .where(uneaten);
        const batches = Arr.flatMap(rows, ({ batchId }) => (batchId === null ? [] : [batchId]));
        const plans = db.select({ id: plannedMeal.id }).from(plannedMeal).where(uneaten);

        yield* db
          .delete(shoppingItem)
          .where(
            and(
              eq(shoppingItem.userId, userId),
              eq(shoppingItem.checked, false),
              or(inArray(shoppingItem.plannedMealId, plans), inArray(shoppingItem.batchId, batches)),
            ),
          );
        yield* db.delete(plannedMeal).where(uneaten);
        yield* db
          .delete(batchCook)
          .where(
            and(
              eq(batchCook.userId, userId),
              inArray(batchCook.id, batches),
              notExists(
                db
                  .select({ id: plannedMeal.id })
                  .from(plannedMeal)
                  .where(eq(plannedMeal.batchId, batchCook.id)),
              ),
            ),
          );
      }).pipe(Effect.orDie);

    const remove = (userId: UserId, id: PlannedMealId) =>
      db
        .delete(plannedMeal)
        .where(and(eq(plannedMeal.id, id), eq(plannedMeal.userId, userId)))
        .returning({ id: plannedMeal.id })
        .pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.orDie,
        );

    const markEaten = (userId: UserId, id: PlannedMealId, mealId: string) =>
      db
        .update(plannedMeal)
        .set({ doneMealId: mealId })
        .where(and(eq(plannedMeal.id, id), eq(plannedMeal.userId, userId)))
        .returning({ id: plannedMeal.id })
        .pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.orDie,
        );

    const withPlanLock = <A, E, R>(userId: UserId, effect: Effect.Effect<A, E, R>) =>
      db
        .transaction(() => lockPlannedMeals(db, userId).pipe(Effect.orDie, Effect.andThen(effect)))
        .pipe(Effect.catchIf(SqlError.isSqlError, Effect.die));

    return PlannedMeals.of({ list, find, fillSlot, clearUneaten, remove, markEaten, withPlanLock });
  }),
);
