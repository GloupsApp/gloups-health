import type { AgentScope, DaySummary, Meal } from '@gloups/contracts';
import type { PersonId } from '@gloups/domain/Person.id';
import type { DaySummary as Summary } from '@gloups/domain/rules/day';
import type { MealView } from '@gloups/domain/rules/meal';
import { Array as Arr, DateTime, Number as Num, String as Str } from 'effect';
import { personPrefix } from '../Photos/photo-key.ts';

/*
 * What the tools answer, in the words agents have had from the start. Some of
 * them name what the journal no longer keeps, and are given what it knows.
 */

/** The least of a food an answer shows: agents were promised more than none, and a small share of little rounds to it. */
const LEAST = 0.1;

/** A meal as agents read it. */
export function mealAnswer({ meal, person }: { readonly meal: MealView; readonly person: PersonId }): Meal {
  const eatenAt = DateTime.toDateUtc(DateTime.makeUnsafe(meal.eatenAt));
  return {
    ...meal,
    eatenAt,
    // A plate still being read is no meal yet: the day counts those apart.
    status: 'analyzed',
    // Where a photo is kept starts with whose it is, which an agent has no use for.
    photos: Arr.map(meal.photos, (key) => ({ id: Str.replace(personPrefix(person), '')(key), takenAt: eatenAt })),
    items: Arr.map(meal.items, (item) => ({
      ...item,
      quantity: item.quantity > 0 ? item.quantity : LEAST,
      alternatives: Arr.copy(item.alternatives),
      photoId: null,
    })),
  };
}

/**
 * The review of the last two weeks, by the scale alone: no permission names
 * hunger, so a rate that is too hard to live with reads as one that held.
 */
const byTheScale = (review: NonNullable<Summary['adjustment']>): DaySummary['adjustment'] => ({
  ...review,
  hungryDays: 0,
  verdict: review.verdict === 'strained' ? 'held' : review.verdict,
});

/**
 * A day as far as the grant reaches. Its meals, totals and targets come with
 * `meals:read`. What agents could read before and no permission names (the
 * watch, hunger, skipped meals, how the target is worked out) is there for
 * its shape, and empty. The consent page and the privacy page say the same.
 */
export function dayAnswer(input: {
  readonly date: string;
  readonly person: PersonId;
  readonly scopes: readonly AgentScope[];
  readonly summary: Summary;
}): DaySummary {
  const { date, person, scopes, summary } = input;
  const planned = Arr.contains(scopes, 'plan:read') ? summary.planned : [];
  const review = Arr.contains(scopes, 'body:read') ? summary.adjustment : null;
  const { alcoholG, budgetKcal, carb, consumedKcal, fat, fiber, pendingCount, protein, remainingKcal } = summary;
  return {
    budgetKcal,
    consumedKcal,
    remainingKcal,
    protein,
    carb,
    fat,
    fiber,
    alcoholG,
    pendingCount,
    meals: Arr.map(summary.meals, (meal) => mealAnswer({ meal, person })),

    plannedKcal: Num.sumAll(Arr.map(planned, (plan) => plan.totalKcal)),
    planned: Arr.map(planned, (plan) => ({
      ...plan,
      // A day holds one plan a moment at most, so the moment names it.
      id: `${date}.${plan.mealType}`,
      date,
      ingredients: Arr.copy(plan.ingredients),
      steps: Arr.copy(plan.steps),
    })),

    adjustment: review === null ? null : byTheScale(review),

    // The whole target, so that nothing tells the watch's share of it.
    baseBudgetKcal: budgetKcal,
    activeKcal: 0,
    activeDoneKcal: 0,
    restingKcal: 0,
    movingKcal: 0,
    usualMovingKcal: 0,
    usualSource: 'profile',
    untilRaiseKcal: 0,
    recentActivity: [],
    deltaKcal: 0,
    adjustKcal: 0,
    objectiveSource: 'estimated',
    steps: 0,
    hunger: null,
    asksHunger: false,
    fasted: [],
  };
}
