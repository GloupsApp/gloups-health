import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { Day } from '../Day/Day.aggregate.ts';
import { dateOf, type DayId, isDayId } from '../Day/Day.id.ts';
import { PlanRemoved } from '../Day/RemovePlan.command.ts';
import { isPersonId, mustOwn } from '../owned.ts';
import type { PersonId } from '../Person.id.ts';
import { BatchCalledOff } from './CallOffBatch.command.ts';
import { Cooking } from './Cooking.aggregate.ts';
import { ShoppingItemsRemoved } from './RemoveShoppingItems.command.ts';
import { datesOf } from './CookingSession.ts';
import type { ShoppingItem } from './ShoppingItem.ts';
import { ShoppingList } from './ShoppingList.aggregate.ts';
import { StartOver } from './StartOver.command.ts';

interface Keys {
  readonly days: readonly DayId[];
  readonly shopping: PersonId;
  readonly cooking: PersonId;
}

/** The days, the list and the session change together: a plan never leaves without its shopping. */
export class StartingOver extends Domain.Decision(StartOver, {
  reads: { days: Day, shopping: ShoppingList, cooking: Cooking },
  keyOf: ({ days, person }): Keys => ({ days: Arr.dedupe(days), shopping: person, cooking: person }),
  decide: Effect.fn(function* ({ cooking, days, shopping }, command) {
    yield* mustOwn(command.person, isPersonId);
    yield* Effect.forEach(command.days, (day) => mustOwn(day, isDayId), { concurrency: 1, discard: true });

    const left = Arr.flatMap(days, (day) =>
      Arr.flatMap(day.state.plans, ({ batchId, doneMealId, mealType }) =>
        doneMealId === null ? [{ day, date: dateOf(day.id), mealType, batchId }] : [],
      ),
    );
    const { current } = cooking.state;
    // A box may still be on a day nobody asked about. On one of these, only what was eaten stays.
    const isThere = ({ date }: { readonly date: string }) => {
      const day = Option.getOrNull(Arr.findFirst(days, (one) => dateOf(one.id) === date));
      return (
        day === null || Arr.some(day.state.plans, (plan) => plan.batchId === current?.id && plan.doneMealId !== null)
      );
    };
    const over = current === null || Arr.some(current.boxes, isThere) ? null : current;

    const isForThem = ({ batchId, plannedFor }: ShoppingItem) =>
      Arr.some(
        left,
        (plan) =>
          (plan.date === plannedFor?.date && plan.mealType === plannedFor.mealType) ||
          (batchId !== null && plan.batchId === batchId),
      ) ||
      (over !== null && batchId === over.id);
    const unbought = Arr.filter(shopping.state.items, (item) => !item.checked && isForThem(item));
    return [
      ...Arr.map(left, ({ day, mealType }) => day.record(PlanRemoved.make({ mealType }))),
      ...(unbought.length === 0
        ? []
        : [shopping.record(ShoppingItemsRemoved.make({ itemIds: Arr.map(unbought, (item) => item.id) }))]),
      // Said yes to a moment ago, its boxes may still be on their way to these days.
      ...(over === null ? [] : [cooking.record(BatchCalledOff.make({ batchId: over.id, dates: datesOf(over) }))]),
    ];
  }),
}) {}
