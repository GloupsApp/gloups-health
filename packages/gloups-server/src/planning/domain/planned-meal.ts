import type { FavoriteLine, MealType, PlannedMeal, PlannedMealInput } from '@gloups/contracts';
import { Schema } from 'effect';
import { dual } from 'effect/Function';

export const PlannedMealId = Schema.String.pipe(Schema.brand('PlannedMealId'));
export type PlannedMealId = typeof PlannedMealId.Type;

export interface Slot {
  readonly date: string;
  readonly mealType: MealType;
}

/** What a slot holds. Anything left over from the meal it replaces is cleared. */
export type SlotContent = Omit<PlannedMeal, 'id' | 'date' | 'mealType'>;

/** The figures of a meal already eaten, enough to plan it again. */
export type SourceMeal = Pick<
  PlannedMeal,
  'title' | 'totalKcal' | 'proteinG' | 'carbG' | 'fatG' | 'fiberG'
>;

export interface MealEntry {
  readonly title: string;
  readonly mealType: MealType;
  readonly items: FavoriteLine[];
}

export function slotContent(input: PlannedMealInput): SlotContent {
  return {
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
}

/** The same slot, filled from a meal already eaten: its figures are known. */
export const inputFromMeal: {
  (meal: SourceMeal): (slot: Slot) => PlannedMealInput;
  (slot: Slot, meal: SourceMeal): PlannedMealInput;
} = dual(
  2,
  (slot: Slot, meal: SourceMeal): PlannedMealInput => ({ ...slot, ...meal, minutes: null, ingredients: [] }),
);

/**
 * The plan becomes the meal. Its own figures are declared, not guessed, so the
 * day counts it the moment it is cooked, photo or no photo.
 */
export function mealFromPlan(plan: PlannedMeal): MealEntry {
  return {
    title: plan.title,
    mealType: plan.mealType,
    items: [
      {
        name: plan.title,
        quantity: 1,
        unit: 'portion',
        grams: null,
        hidden: false,
        kcal: plan.totalKcal,
        proteinG: plan.proteinG,
        carbG: plan.carbG,
        fatG: plan.fatG,
        fiberG: plan.fiberG,
        alcoholG: 0,
      },
    ],
  };
}
