import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { Account } from '../Account/Account.aggregate.ts';
import { reserveAnalysis } from '../Account/allowance.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { mustOwn, personOf } from '../owned.ts';
import { AskEstimate, EstimateAsked } from './AskEstimate.command.ts';
import { Day } from './Day.aggregate.ts';
import { isDayId } from './Day.id.ts';
import { type DayState, holdsMeal, photosGivenUp } from './Day.state.ts';
import { arePhotosOf } from './Meal.ts';
import { MealNotFound } from './MealNotFound.rejection.ts';
import { photosOf, runOf } from './Reading.ts';
import { MealRemoved } from './RemoveMeal.command.ts';

/**
 * Whether there is nothing to ask: this reading is known, or its new meal is
 * there or being read under another name. Asking again would pay for it twice.
 */
function isSettled(day: DayState, { aim, mealId, readingId }: Pick<AskEstimate, 'aim' | 'mealId' | 'readingId'>): boolean {
  if (Arr.some(day.reading, (one) => one.id === readingId)) return true;
  if (aim._tag !== 'NewMeal') return false;
  return (
    holdsMeal({ day, mealId }) || Arr.some(day.reading, (one) => one.mealId === mealId && one.failed === null)
  );
}

/** An analysis is set aside in the same step as the reading that needs it, or neither happens. */
export class AskingEstimate extends Domain.Decision(AskEstimate, {
  reads: { day: Day, account: Account },
  keyOf: (command) => ({ day: command.day, account: personOf(command.day) }),
  decide: Effect.fn(function* ({ account, day }, { aim, day: id, eatenAt, language, mealId, readingId }, { now }) {
    yield* mustOwn(id, isDayId);
    const photos = photosOf(aim);
    if (!arePhotosOf({ keys: photos, day: id, mealId })) return yield* NotYours.make();
    const runId = runOf({ day: id, readingId });
    // A reading leaves the day with its answer. Its name still pays for nothing else: the account holds it.
    if (isSettled(day.state, { aim, mealId, readingId }) || Arr.contains(account.state.analyses.ids, runId)) return [];
    if (aim._tag !== 'NewMeal' && !holdsMeal({ day: day.state, mealId })) {
      return yield* MealNotFound.make();
    }

    const reserved = yield* reserveAnalysis({ account: account.state, runId, now });
    // Told in words once its photo could not be read: nothing shows that photo any more.
    const unused = photosGivenUp({ day: day.state, mealId, kept: photos });
    return [
      ...(Arr.isArrayNonEmpty(unused) ? [day.record(MealRemoved.make({ mealId, photos: unused, unread: [] }))] : []),
      day.record(EstimateAsked.make({ readingId, mealId, aim, eatenAt, language })),
      ...Arr.map(reserved, (event) => account.record(event)),
    ];
  }),
}) {}
