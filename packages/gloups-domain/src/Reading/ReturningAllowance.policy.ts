import * as Domain from '@alchemy.run/domain';
import * as Effect from 'effect/Effect';

import { Account } from '../Account/Account.aggregate.ts';
import { ReturnAllowance } from '../Account/ReturnAllowance.command.ts';
import { Day } from '../Day/Day.aggregate.ts';
import { ReadingDismissed } from '../Day/DismissReading.command.ts';
import { EstimateFailed } from '../Day/FailEstimate.command.ts';
import { MealMovedAway } from '../Day/MoveMeal.command.ts';
import { runOf } from '../Day/Reading.ts';
import { MealRemoved } from '../Day/RemoveMeal.command.ts';
import { personOf } from '../owned.ts';

/** Gives an analysis back when nothing came of it: it failed, or was stopped before any food was shown. */
export class ReturningAllowance extends Domain.Policy('ReturningAllowance', {
  from: Day,
  on: [EstimateFailed, MealRemoved, MealMovedAway, ReadingDismissed],
}) {}

/** The readings an event ended for nothing. */
function endedForNothing(event: EstimateFailed | MealRemoved | MealMovedAway | ReadingDismissed): readonly string[] {
  if (event._tag === 'EstimateFailed') return [event.readingId];
  if (event._tag === 'ReadingDismissed') return event.unread ? [event.readingId] : [];
  return event.unread;
}

export const ReturningAllowanceLive = ReturningAllowance.toLayer(
  Effect.map(
    Account,
    (accounts) =>
      ({ event, source: { id: day } }) =>
        Effect.forEach(
          endedForNothing(event),
          (readingId) =>
            accounts.send(
              ReturnAllowance.make({
                person: personOf(day),
                runId: runOf({ day, readingId }),
                wasted: event._tag !== 'EstimateFailed' || event.reason !== 'unavailable',
              }),
            ),
          { concurrency: 1, discard: true },
        ),
  ),
);
