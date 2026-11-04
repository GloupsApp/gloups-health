import { z } from 'zod';
import { mealTypeSchema, type MealType } from './meal';

/** What a recipe needs, in the words a shopping list uses. */
export const plannedIngredientSchema = z.object({
  name: z.string().min(1),
  /** "300 g", "2", or nothing when the quantity goes without saying. */
  quantity: z.string().nullable().default(null),
  /** What to take if the shelf is empty, playing the same part: null when it never runs out. */
  alternative: z.string().nullable().default(null),
});

export const plannedMealSchema = z.object({
  id: z.string(),
  /** The calendar day it is planned for, YYYY-MM-DD. */
  date: z.string(),
  mealType: mealTypeSchema,
  title: z.string(),
  totalKcal: z.number().int().nonnegative(),
  proteinG: z.number().nonnegative(),
  carbG: z.number().nonnegative(),
  fatG: z.number().nonnegative(),
  fiberG: z.number().nonnegative(),
  /** How long it takes to cook; null when nobody knows. */
  minutes: z.number().int().positive().nullable().default(null),
  ingredients: z.array(plannedIngredientSchema).default([]),
  /** What makes it good to eat, in one line; null for a meal copied from the journal. */
  description: z.string().nullable().default(null),
  /** How to cook it, one short sentence a step. */
  steps: z.array(z.string()).default([]),
  /** The meal it became, once eaten. */
  doneMealId: z.string().nullable().default(null),
  /** Set when it is a box from a batch session. */
  batchId: z.string().nullable().default(null),
  /** Where it waits and how it comes back: "Au congélateur, à sortir la veille. 3 min au micro-ondes". */
  note: z.string().nullable().default(null),
});

export const plannedListSchema = z.object({ planned: z.array(plannedMealSchema) });

export const plannedMealInputSchema = plannedMealSchema
  .omit({ id: true, doneMealId: true, batchId: true, note: true })
  .partial({ proteinG: true, carbG: true, fatG: true, fiberG: true, description: true, steps: true });

/** Planning what is already in the journal: the meal carries its own figures. */
export const plannedFromMealSchema = z.object({
  date: z.string(),
  mealType: mealTypeSchema,
  mealId: z.string().min(1),
});

export type PlannedFromMeal = z.infer<typeof plannedFromMealSchema>;
export type PlannedIngredient = z.infer<typeof plannedIngredientSchema>;
export type PlannedMeal = z.infer<typeof plannedMealSchema>;
export type PlannedMealInput = z.infer<typeof plannedMealInputSchema>;

/** A slot holds one meal: planning a second one replaces the first. */
export function plannedFor(planned: PlannedMeal[], date: string, mealType: string) {
  return planned.find((meal) => meal.date === date && meal.mealType === mealType) ?? null;
}

/** What each moment takes out of a day: the dessert or snack has its part, so meals leave it room. */
export const MEAL_SHARE: Record<MealType, number> = { breakfast: 0.2, lunch: 0.28, dinner: 0.27, snack: 0.1 };
/** Never planned and always kept: coffee, drinks, a fruit, what gets eaten on the side. */
const EXTRAS_SHARE = 0.15;

/**
 * One meal's calories on a day: what is left, shared among the moments still
 * open and the extras in proportion to their parts, so the open moments
 * together never get more than the day has. A snack never grows past its own part.
 */
export function mealTargetKcal(input: {
  mealType: MealType;
  budgetKcal: number;
  remainingKcal: number;
  /** Moments already eaten, planned, gone without that day, or behind the clock. */
  settled: MealType[];
  /** Moments the person usually goes without. */
  skipped: MealType[];
}): number {
  const taken = (Object.keys(MEAL_SHARE) as MealType[]).filter(
    (moment) => moment === input.mealType || !input.skipped.includes(moment),
  );
  const open = taken.filter((moment) => moment === input.mealType || !input.settled.includes(moment));
  const sum = (moments: MealType[]) =>
    moments.reduce((total, moment) => total + MEAL_SHARE[moment], EXTRAS_SHARE);

  const kcal = Math.round((Math.max(0, input.remainingKcal) * MEAL_SHARE[input.mealType]) / sum(open));
  return input.mealType === 'snack'
    ? Math.min(kcal, Math.round((input.budgetKcal * MEAL_SHARE.snack) / sum(taken)))
    : kcal;
}
