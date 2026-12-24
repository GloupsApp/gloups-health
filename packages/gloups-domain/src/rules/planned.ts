import * as Arr from 'effect/Array';
import * as Option from 'effect/Option';
import * as Rec from 'effect/Record';
import * as Schema from 'effect/Schema';

import { declared, type Food, MealType } from './meal.ts';

/** What a recipe needs, in the words a shopping list uses. */
export const Ingredient = Schema.Struct({
  name: Schema.String,
  /** "300 g", "2", or null when the quantity goes without saying. */
  quantity: Schema.NullOr(Schema.String),
  /** What to take if the shelf is empty, playing the same part: null when it never runs out. */
  alternative: Schema.NullOr(Schema.String),
});
export type Ingredient = typeof Ingredient.Type;

/** What is planned for a moment. */
export const Plan = Schema.Struct({
  title: Schema.String,
  totalKcal: Schema.Int,
  proteinG: Schema.Finite,
  carbG: Schema.Finite,
  fatG: Schema.Finite,
  fiberG: Schema.Finite,
  /** How long it takes to cook; null when nobody knows. */
  minutes: Schema.NullOr(Schema.Int),
  ingredients: Schema.Array(Ingredient),
  /** What makes it good to eat, in one line; null for a meal copied from the journal. */
  description: Schema.NullOr(Schema.String),
  /** How to cook it, one short sentence a step. */
  steps: Schema.Array(Schema.String),
  /** The meal it became, once eaten. */
  doneMealId: Schema.NullOr(Schema.String),
  /** Set when it is a box from a batch session. */
  batchId: Schema.NullOr(Schema.String),
  /** Where it waits and how it comes back: "Au congélateur, à sortir la veille. 3 min au micro-ondes". */
  note: Schema.NullOr(Schema.String),
});
export type Plan = typeof Plan.Type;

/** A plan in its place: a day holds one per moment at most. */
export const PlannedMeal = Schema.Struct({ mealType: MealType, ...Plan.fields });
export type PlannedMeal = typeof PlannedMeal.Type;

/**
 * Which plan someone means: the dish on their screen. A moment alone would name
 * whatever another phone has planned there since.
 */
export const Dish = Schema.Struct({ title: Schema.String, batchId: Schema.NullOr(Schema.String) });
export type Dish = typeof Dish.Type;

export function dishOf({ batchId, title }: Plan): Dish {
  return { title, batchId };
}

/** What is planned for a moment, if it is still this dish. */
export function plannedDish({ dish, mealType, plans }: {
  readonly plans: readonly PlannedMeal[];
  readonly mealType: MealType;
  readonly dish: Dish;
}): PlannedMeal | null {
  return Option.getOrNull(
    Arr.findFirst(
      plans,
      (plan) => plan.mealType === mealType && plan.title === dish.title && plan.batchId === dish.batchId,
    ),
  );
}

/** A plan with nothing said but its title and calories, for what a request leaves out. */
export function planOf(said: Pick<Plan, 'title' | 'totalKcal'> & Partial<Plan>): Plan {
  return {
    proteinG: 0,
    carbG: 0,
    fatG: 0,
    fiberG: 0,
    minutes: null,
    ingredients: [],
    description: null,
    steps: [],
    doneMealId: null,
    batchId: null,
    note: null,
    ...said,
  };
}

/** A meal already eaten, planned again: its figures are known, and there is nothing to cook by. */
export function planFromMeal(
  meal: Pick<Plan, 'title' | 'totalKcal' | 'proteinG' | 'carbG' | 'fatG' | 'fiberG'>,
): Plan {
  return planOf({
    title: meal.title,
    totalKcal: meal.totalKcal,
    proteinG: meal.proteinG,
    carbG: meal.carbG,
    fatG: meal.fatG,
    fiberG: meal.fiberG,
  });
}

/**
 * The plan as a meal holds it. Its own figures are declared, not guessed, so
 * the day counts it the moment it is cooked, photo or no photo.
 */
export function foodFromPlan(plan: Plan): Food {
  return declared({
    name: plan.title,
    hidden: false,
    portion: {
      quantity: 1,
      unit: 'portion',
      grams: null,
      kcal: plan.totalKcal,
      proteinG: plan.proteinG,
      carbG: plan.carbG,
      fatG: plan.fatG,
      fiberG: plan.fiberG,
      alcoholG: 0,
    },
  });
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
  readonly mealType: MealType;
  readonly budgetKcal: number;
  readonly remainingKcal: number;
  /** Moments already eaten, planned, gone without that day, or behind the clock. */
  readonly settled: readonly MealType[];
  /** Moments the person usually goes without. */
  readonly skipped: readonly MealType[];
}): number {
  const taken = Arr.filter(
    Rec.keys(MEAL_SHARE),
    (moment) => moment === input.mealType || !input.skipped.includes(moment),
  );
  const open = Arr.filter(taken, (moment) => moment === input.mealType || !input.settled.includes(moment));
  const sum = (moments: readonly MealType[]) =>
    Arr.reduce(moments, EXTRAS_SHARE, (total, moment) => total + MEAL_SHARE[moment]);

  const kcal = Math.round((Math.max(0, input.remainingKcal) * MEAL_SHARE[input.mealType]) / sum(open));
  return input.mealType === 'snack'
    ? Math.min(kcal, Math.round((input.budgetKcal * MEAL_SHARE.snack) / sum(taken)))
    : kcal;
}
