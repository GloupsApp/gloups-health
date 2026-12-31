import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { PersonId } from '../Person.id.ts';
import { Verdict } from '../rules/body.ts';
import { Instant } from '../rules/calendar.ts';
import { HungerLevel } from '../rules/day.ts';
import { MealType } from '../rules/meal.ts';

/** A past day as the journal lists it: `JournalDay`, as it travels. */
export const ReviewedDay = Schema.Struct({
  date: Schema.String,
  meals: Schema.Array(
    Schema.Struct({
      eatenAt: Instant,
      mealType: MealType,
      totalKcal: Schema.Finite,
      proteinG: Schema.Finite,
      carbG: Schema.Finite,
      fatG: Schema.Finite,
      fiberG: Schema.Finite,
    }),
  ),
  hunger: Schema.NullOr(HungerLevel),
  fasted: Schema.Array(MealType),
});

export class BudgetReviewed extends Domain.Event('BudgetReviewed', {
  /** When to look again. */
  reviewAfter: Instant,
  /** Null when there was nothing to say. */
  verdict: Schema.NullOr(Verdict),
  /** The whole correction from now on. */
  adjustKcal: Schema.Int,
}) {}

/**
 * Reads the last four weeks against the scale. Only the server sends it, with
 * the days since `reviewSchedule(...).since`; before the review is due it
 * changes nothing.
 */
export class ReviewBudget extends Domain.Command('ReviewBudget', {
  input: { person: PersonId, window: Schema.Array(ReviewedDay) },
  events: [BudgetReviewed],
}) {}
