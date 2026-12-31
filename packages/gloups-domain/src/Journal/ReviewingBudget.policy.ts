import * as Domain from '@alchemy.run/domain';
import * as DateTime from 'effect/DateTime';
import * as Effect from 'effect/Effect';

import { Body } from '../Body/Body.aggregate.ts';
import { ReviewBudget } from '../Body/ReviewBudget.command.ts';
import { HealthSynced } from '../Body/SyncHealth.command.ts';
import { WeighedIn } from '../Body/WeighIn.command.ts';
import { MealLogged } from '../Day/LogMeal.command.ts';
import { personOf } from '../owned.ts';
import { PersonId } from '../Person.id.ts';
import { reviewSchedule } from '../rules/budget-review.ts';
import { addDays, utcDay } from '../rules/calendar.ts';
import { MonthBook } from './MonthBook.view.ts';
import { readDays } from './read-days.ts';

/**
 * Has the budget reviewed once it is due, when a meal or a weight comes in.
 * One queue a person: two of them at once would each find the review due.
 */
export class ReviewingBudget extends Domain.Policy('ReviewingBudget', {
  from: [MonthBook, Body],
  on: [MealLogged, WeighedIn, HealthSynced],
  key: PersonId,
  keyOf: { MonthBook: ({ source }) => personOf(source), Body: ({ source }) => source.id },
}) {}

export const ReviewingBudgetLive = ReviewingBudget.toLayer(
  Effect.gen(function* () {
    const bodies = yield* Body;
    const books = yield* MonthBook;
    return Effect.fn(function* ({ envelope, key: person }) {
      const body = yield* bodies.get(person);
      const now = DateTime.toEpochMillis(envelope.at);
      const { due, since } = reviewSchedule({ body, now });
      // A body with no event yet has not started, whatever its schedule says. Almost every meal stops here.
      if (body.startedAt === 0 || due > now) return;

      // A day more on each side, for the clocks west and east of UTC. The rule keeps to its window.
      const from = addDays(utcDay(since), -1);
      const to = addDays(utcDay(now), 1);
      const window = yield* readDays(books, { person, from, to });
      yield* bodies.send(ReviewBudget.make({ person, window }));
    });
  }),
);
