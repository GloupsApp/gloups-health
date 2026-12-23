import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { mustOwn } from '../owned.ts';
import { Day } from './Day.aggregate.ts';
import { isDayId } from './Day.id.ts';
import { holdsMeal, unreadOf } from './Day.state.ts';
import { MealLogged } from './LogMeal.command.ts';
import { MealNotFound } from './MealNotFound.rejection.ts';
import { MealMovedAway, MoveMeal } from './MoveMeal.command.ts';

/** A meal is on one day or the other, never on both and never lost. */
export class MovingMeal extends Domain.Decision(MoveMeal, {
  reads: { from: Day, to: Day },
  keyOf: ({ from, to }) => ({ from, to }),
  transitions: {
    TheMealArrives: ({ after, command, events }) =>
      events.length === 0 || holdsMeal({ day: after.to, mealId: command.mealId }),
  },
  decide: Effect.fn(function* ({ from, to }, { eatenAt, mealId, mealType, ...command }) {
    yield* mustOwn(command.from, isDayId);
    yield* mustOwn(command.to, isDayId);
    const meal = Option.getOrNull(Arr.findFirst(from.state.meals, (one) => one.id === mealId));
    if (meal === null) {
      // Sent again after its receipt is gone: it has already arrived.
      return holdsMeal({ day: to.state, mealId }) ? [] : yield* MealNotFound.make();
    }
    return [
      from.record(MealMovedAway.make({ mealId, to: command.to, unread: unreadOf({ day: from.state, mealId }) })),
      to.record(MealLogged.make({ meal: { ...meal, eatenAt, mealType } })),
    ];
  }),
}) {}
