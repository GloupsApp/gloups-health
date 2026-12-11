import type { Estimation, Meal, MealType } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import type { StoredLine, StoredMeal, totalsFor } from '../domain/meal';

export type MealTotals = ReturnType<typeof totalsFor>;
/** The figures and portion a line can be given, without its identity. */
export type LineValues = Omit<StoredLine, 'id' | 'photoId'>;
/** A line about to be written. */
export type NewLine = Omit<LineValues, 'alternatives'> & { readonly alternatives?: unknown };

export interface NewMeal extends MealTotals {
  readonly requestId?: string | null;
  readonly eatenAt: Date;
  readonly mealType: string;
  readonly source: string;
  readonly title: string;
  readonly model?: string | null;
}

/** Where meals are kept. */
export class MealRecords extends Context.Service<
  MealRecords,
  {
    alreadyLogged(userId: UserId, requestId: string | undefined): Effect.Effect<Meal | null>;
    /** The person's clock. */
    timeZone(userId: UserId): Effect.Effect<string>;
    recent(userId: UserId, mealType?: MealType): Effect.Effect<{ id: string; title: string; totalKcal: number }[]>;
    find(userId: UserId, mealId: string): Effect.Effect<StoredMeal | undefined>;
    /** Answers the key, null when the meal has no such photo, undefined without the meal. */
    photoKey(userId: UserId, mealId: string, photoId?: string): Effect.Effect<string | null | undefined>;
    remove(mealId: string): Effect.Effect<void>;
    /** Where a meal of this moment belongs, for a person's habits. */
    place(userId: UserId, mealType: MealType, loggedAt: Date): Effect.Effect<Date>;
    insert(userId: UserId, meal: NewMeal, lines: readonly NewLine[]): Effect.Effect<Meal>;
    update(
      mealId: string,
      patch: { title?: string; eatenAt?: Date; mealType?: string },
    ): Effect.Effect<Meal>;
    /** One line changes, and the meal's totals with it. */
    changeLine(
      mealId: string,
      itemId: string,
      line: Partial<LineValues>,
      totals: MealTotals,
    ): Effect.Effect<Meal>;
    addLines(mealId: string, lines: readonly NewLine[], totals: MealTotals): Effect.Effect<Meal>;
    removeLines(mealId: string, itemIds: readonly string[], totals: MealTotals): Effect.Effect<Meal>;
    /** The assumed lines stop being a guess, and the figures stay. */
    settleHidden(mealId: string, itemIds: readonly string[]): Effect.Effect<Meal>;
    /** The lines leave for a meal of their own, in one transaction. */
    split(
      userId: UserId,
      mealId: string,
      itemIds: readonly string[],
      kept: MealTotals,
      taken: NewMeal,
      lines: readonly NewLine[],
    ): Effect.Effect<{ left: Meal; taken: Meal }>;
    /** Every line and the totals move at once. */
    rewrite(
      mealId: string,
      patch: MealTotals & { scaleFactor?: number; eatenShare?: number },
      lines: readonly StoredLine[],
      fields: readonly (keyof LineValues)[],
    ): Effect.Effect<Meal>;
    /** The model's new answer replaces every line, and the words behind it are kept. */
    replaceEstimation(
      userId: UserId,
      mealId: string,
      text: string,
      estimation: Estimation,
    ): Effect.Effect<Meal>;
    noteCorrection(userId: UserId, mealId: string, text: string): Effect.Effect<void>;
    /** What the estimate claimed against what the person said it was. */
    notePortionFix(
      userId: UserId,
      source: string,
      item: { name: string; unit: string; quantity: number; kcal: number },
      realQuantity: number,
      realKcal: number,
    ): Effect.Effect<void>;
  }
>()('@gloups/server/logging/application/meal-records/MealRecords') {}
