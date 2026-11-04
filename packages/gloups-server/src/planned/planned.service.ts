import { Effect } from 'effect';
import { and, between, eq, inArray, isNull, notExists, or } from 'drizzle-orm';
import { batchCook, plannedMeal, shoppingItem } from '../db/schema';
import { requireRow } from '../db/rows';
import { NotFoundException } from '../http/errors';
import type { Meal, MealType, PlannedMeal, PlannedMealInput } from '@mioum/contracts';
import { plannedIngredientSchema } from '@mioum/contracts';
import { z } from 'zod';
import type { Database } from '../db/database';
import type { MealsService } from '../meals/meals.service';
import { lockPlannedMeals } from './planned-lock';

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

const ingredients = z.array(plannedIngredientSchema).catch([]);
const steps = z.array(z.string()).catch([]);

export function toDomain(row: Row): PlannedMeal {
  return {
    id: row.id,
    date: row.date.toISOString().slice(0, 10),
    mealType: row.mealType.toLowerCase() as MealType,
    title: row.title,
    totalKcal: row.totalKcal,
    proteinG: row.proteinG,
    carbG: row.carbG,
    fatG: row.fatG,
    fiberG: row.fiberG,
    minutes: row.minutes,
    ingredients: ingredients.parse(row.ingredients),
    description: row.description,
    steps: steps.parse(row.steps),
    doneMealId: row.doneMealId,
    batchId: row.batchId,
    note: row.note,
  };
}

/** A Postgres date column holds midnight UTC, whatever the person's clock says. */
export function dateColumn(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

export class PlannedService {
  constructor(
    private readonly db: Database,
    private readonly meals: MealsService,
  ) {}

  list(userId: string, from: string, to: string) {
    return Effect.gen({ self: this }, function* () {
      const rows = yield* this.db.query.plannedMeal.findMany({
        where: { userId, date: { gte: dateColumn(from), lte: dateColumn(to) } },
        orderBy: { date: 'asc', mealType: 'asc' },
      });
      return rows.map(toDomain);
    });
  }

  /** One meal per slot: planning a second dinner replaces the first. */
  plan(userId: string, input: PlannedMealInput) {
    return Effect.gen({ self: this }, function* () {
      const values = {
        title: input.title,
        totalKcal: input.totalKcal,
        proteinG: input.proteinG ?? 0,
        carbG: input.carbG ?? 0,
        fatG: input.fatG ?? 0,
        fiberG: input.fiberG ?? 0,
        minutes: input.minutes,
        ingredients: input.ingredients,
        description: input.description ?? null,
        steps: input.steps ?? [],
        doneMealId: null,
        batchId: null,
        note: null,
      };

      const slot = {
        userId,
        date: dateColumn(input.date),
        mealType: input.mealType.toUpperCase() as Uppercase<MealType>,
      };
      const row = yield* this.db.transaction((tx) =>
        Effect.gen(function* () {
          yield* lockPlannedMeals(tx, userId);
          // A meal replaced takes the lines not yet bought for it off the list.
          const previous = tx
            .select({ id: plannedMeal.id })
            .from(plannedMeal)
            .where(
              and(
                eq(plannedMeal.userId, userId),
                eq(plannedMeal.date, slot.date),
                eq(plannedMeal.mealType, slot.mealType),
              ),
            );
          yield* tx
            .delete(shoppingItem)
            .where(
              and(
                eq(shoppingItem.userId, userId),
                eq(shoppingItem.checked, false),
                inArray(shoppingItem.plannedMealId, previous),
              ),
            );

          const [saved] = yield* tx
            .insert(plannedMeal)
            .values({ ...slot, ...values })
            .onConflictDoUpdate({
              target: [plannedMeal.userId, plannedMeal.date, plannedMeal.mealType],
              set: values,
            })
            .returning();
          return requireRow(saved);
        }),
      );
      return toDomain(row);
    });
  }

  /** The same slot, filled from a meal already eaten: its figures are known. */
  planFromMeal(userId: string, input: { date: string; mealType: MealType; mealId: string }) {
    return Effect.gen({ self: this }, function* () {
      const meal = yield* this.db.query.meal.findFirst({
        where: { id: input.mealId, userId },
        columns: { title: true, totalKcal: true, proteinG: true, carbG: true, fatG: true, fiberG: true },
      });
      if (meal === undefined) return yield* Effect.fail(new NotFoundException('meal_not_found'));

      return yield* this.plan(userId, {
        date: input.date,
        mealType: input.mealType,
        title: meal.title,
        totalKcal: meal.totalKcal,
        proteinG: meal.proteinG,
        carbG: meal.carbG,
        fatG: meal.fatG,
        fiberG: meal.fiberG,
        minutes: null,
        ingredients: [],
      });
    });
  }

  /**
   * The week back to empty: every meal not yet eaten leaves it, with the lines
   * not yet bought for it, and a batch session left without a box goes too.
   */
  clear(userId: string, from: string, to: string) {
    return Effect.gen({ self: this }, function* () {
      const uneaten = and(
        eq(plannedMeal.userId, userId),
        isNull(plannedMeal.doneMealId),
        between(plannedMeal.date, dateColumn(from), dateColumn(to)),
      );

      yield* this.db.transaction((tx) =>
        Effect.gen(function* () {
          yield* lockPlannedMeals(tx, userId);
          const rows = yield* tx
            .selectDistinct({ batchId: plannedMeal.batchId })
            .from(plannedMeal)
            .where(uneaten);
          const batches = rows.flatMap(({ batchId }) => (batchId === null ? [] : [batchId]));
          const plans = tx.select({ id: plannedMeal.id }).from(plannedMeal).where(uneaten);

          yield* tx
            .delete(shoppingItem)
            .where(
              and(
                eq(shoppingItem.userId, userId),
                eq(shoppingItem.checked, false),
                or(inArray(shoppingItem.plannedMealId, plans), inArray(shoppingItem.batchId, batches)),
              ),
            );
          yield* tx.delete(plannedMeal).where(uneaten);
          yield* tx
            .delete(batchCook)
            .where(
              and(
                eq(batchCook.userId, userId),
                inArray(batchCook.id, batches),
                notExists(
                  tx
                    .select({ id: plannedMeal.id })
                    .from(plannedMeal)
                    .where(eq(plannedMeal.batchId, batchCook.id)),
                ),
              ),
            );
        }),
      );
    });
  }

  remove(userId: string, id: string) {
    return this.db.transaction((tx) =>
      Effect.gen(function* () {
        yield* lockPlannedMeals(tx, userId);
        const [removed] = yield* tx
          .delete(plannedMeal)
          .where(and(eq(plannedMeal.id, id), eq(plannedMeal.userId, userId)))
          .returning({ id: plannedMeal.id });
        if (!removed) return yield* Effect.fail(new NotFoundException('planned_not_found'));
      }),
    );
  }

  /**
   * The plan becomes the meal. Its own figures are declared, not guessed, so
   * the day counts it the moment it is cooked, photo or no photo.
   */
  eaten(userId: string, id: string, now = new Date()) {
    return this.db.transaction((tx) =>
      Effect.gen({ self: this }, function* () {
        yield* lockPlannedMeals(tx, userId);
        const row = yield* tx.query.plannedMeal.findFirst({ where: { id, userId } });
        if (!row) return yield* Effect.fail(new NotFoundException('planned_not_found'));

        if (row.doneMealId !== null) {
          const existing = yield* this.meals.get(userId, row.doneMealId).pipe(
            Effect.catchIf(
              (error) => error instanceof NotFoundException,
              () => Effect.undefined,
            ),
          );
          if (existing) return existing;
        }

        const planned = toDomain(row);
        const { meal } = yield* this.meals.create(
          userId,
          {
            title: planned.title,
            mealType: planned.mealType,
            items: [
              {
                name: planned.title,
                quantity: 1,
                unit: 'portion',
                grams: null,
                hidden: false,
                kcal: planned.totalKcal,
                proteinG: planned.proteinG,
                carbG: planned.carbG,
                fatG: planned.fatG,
                fiberG: planned.fiberG,
                alcoholG: 0,
              },
            ],
          },
          now,
        );

        const [updated] = yield* tx
          .update(plannedMeal)
          .set({ doneMealId: meal.id })
          .where(and(eq(plannedMeal.id, id), eq(plannedMeal.userId, userId)))
          .returning({ id: plannedMeal.id });
        if (!updated) return yield* Effect.fail(new NotFoundException('planned_not_found'));
        return meal satisfies Meal;
      }),
    );
  }
}
