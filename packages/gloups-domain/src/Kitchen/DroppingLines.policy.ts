import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { Day } from '../Day/Day.aggregate.ts';
import { dateOf } from '../Day/Day.id.ts';
import { MealPlanned } from '../Day/PlanMeal.command.ts';
import { personOf } from '../owned.ts';
import { DropLines } from './DropLines.command.ts';
import { ShoppingList } from './ShoppingList.aggregate.ts';

/** A dish planned in the place of another takes what was still to buy for that one off the list. */
export class DroppingLines extends Domain.Policy('DroppingLines', { from: Day, on: [MealPlanned] }) {}

export const DroppingLinesLive = DroppingLines.toLayer(
  Effect.gen(function* () {
    const days = yield* Day;
    const lists = yield* ShoppingList;
    return Effect.fn(function* ({ event, source }) {
      const { mealType } = event.plan;
      // The dish planned there now and not that of the event: a later one may have its lines on the list already.
      const { plans } = yield* days.get(source.id);
      const plan = Option.getOrNull(Arr.findFirst(plans, (one) => one.mealType === mealType));
      if (plan === null) return;
      const plannedFor = { date: dateOf(source.id), mealType, title: plan.title };
      yield* lists.send(DropLines.make({ person: personOf(source.id), plannedFor }));
    });
  }),
);
