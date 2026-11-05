import * as Schema from 'effect/Schema';
import { text, nonNegative, nonNegativeInt, positiveInt, list, withDefault } from './schema';
import { mealTypeSchema, type MealType } from './meal';

/** What a recipe needs, in the words a shopping list uses. */
export const plannedIngredientSchema = Schema.Struct({
  name: text(1),
  /** "300 g", "2", or nothing when the quantity goes without saying. */
  quantity: withDefault(Schema.NullOr(Schema.String), null),
  /** What to take if the shelf is empty, playing the same part: null when it never runs out. */
  alternative: withDefault(Schema.NullOr(Schema.String), null),
});

export const plannedMealSchema = Schema.Struct({
  id: Schema.String,
  /** The calendar day it is planned for, YYYY-MM-DD. */
  date: Schema.String,
  mealType: mealTypeSchema,
  title: Schema.String,
  totalKcal: nonNegativeInt,
  proteinG: nonNegative,
  carbG: nonNegative,
  fatG: nonNegative,
  fiberG: nonNegative,
  /** How long it takes to cook; null when nobody knows. */
  minutes: withDefault(Schema.NullOr(positiveInt), null),
  ingredients: withDefault(list(plannedIngredientSchema), []),
  /** What makes it good to eat, in one line; null for a meal copied from the journal. */
  description: withDefault(Schema.NullOr(Schema.String), null),
  /** How to cook it, one short sentence a step. */
  steps: withDefault(list(Schema.String), []),
  /** The meal it became, once eaten. */
  doneMealId: withDefault(Schema.NullOr(Schema.String), null),
  /** Set when it is a box from a batch session. */
  batchId: withDefault(Schema.NullOr(Schema.String), null),
  /** Where it waits and how it comes back: "Au congélateur, à sortir la veille. 3 min au micro-ondes". */
  note: withDefault(Schema.NullOr(Schema.String), null),
});

export const plannedListSchema = Schema.Struct({ planned: list(plannedMealSchema) });

const planned = plannedMealSchema.fields;

export const plannedMealInputSchema = Schema.Struct({
  date: planned.date,
  mealType: planned.mealType,
  title: planned.title,
  totalKcal: planned.totalKcal,
  proteinG: Schema.optionalKey(planned.proteinG),
  carbG: Schema.optionalKey(planned.carbG),
  fatG: Schema.optionalKey(planned.fatG),
  fiberG: Schema.optionalKey(planned.fiberG),
  minutes: planned.minutes,
  ingredients: planned.ingredients,
  description: planned.description,
  steps: planned.steps,
});

/** Planning what is already in the journal: the meal carries its own figures. */
export const plannedFromMealSchema = Schema.Struct({
  date: Schema.String,
  mealType: mealTypeSchema,
  mealId: text(1),
});

export type PlannedFromMeal = typeof plannedFromMealSchema.Type;
export type PlannedIngredient = typeof plannedIngredientSchema.Type;
export type PlannedMeal = typeof plannedMealSchema.Type;
/** Both are filled in on reading, so a caller building one by hand can leave them out. */
export type PlannedMealInput = Omit<typeof plannedMealInputSchema.Type, 'description' | 'steps'> &
  Partial<Pick<typeof plannedMealInputSchema.Type, 'description' | 'steps'>>;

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
