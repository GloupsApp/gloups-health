import * as Arr from 'effect/Array';

import { activityOn, type ActivityDay } from '../rules/body.ts';
import { reviewBudget } from '../rules/budget-review.ts';
import { weightsToWrite, type WeightReading } from '../rules/health.ts';
import type { JournalDay } from '../rules/journal.ts';
import { ADULT_AGE, ageFromBirthYear } from '../rules/nutrition.ts';
import type { BodyState } from './Body.state.ts';
import { BudgetReviewed } from './ReviewBudget.command.ts';

/** The formulas were fitted on adults, and speak of nobody else. */
export function isAdult(person: { readonly birthYear: number; readonly now: number }): boolean {
  return ageFromBirthYear(person.birthYear, person.now) >= ADULT_AGE;
}

/**
 * What a sync brings that is not known, and that the person has not settled
 * themselves. The phone sends its last weeks each time, most of them sent before.
 */
export function healthNews(input: {
  readonly body: BodyState;
  readonly activity: readonly ActivityDay[];
  readonly weights: readonly WeightReading[];
}) {
  const { body, weights } = input;
  // Of a day sent twice, the last one counts.
  const days = [...new Map(Arr.map(input.activity, (day) => [day.date, day] as const)).values()];
  return {
    activity: Arr.filter(days, ({ activeKcal, date, steps }) => {
      const known = activityOn(body.activity, date);
      return known?.activeKcal !== activeKcal || known.steps !== steps;
    }),
    weights: weightsToWrite({ readings: weights, stored: body.weighIns, deleted: body.deleted }).writes,
  };
}

/** The review of the budget, once it is due. */
export function budgetReview(input: {
  readonly body: BodyState;
  readonly days: readonly JournalDay[];
  readonly now: number;
}): readonly BudgetReviewed[] {
  // Before its first event a body has not started, and its first weeks are still to come.
  const outcome = input.body.startedAt === 0 ? null : reviewBudget(input);
  return outcome === null ? [] : [BudgetReviewed.make(outcome)];
}
