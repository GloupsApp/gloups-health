import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';

import { Day } from '../Day/Day.aggregate.ts';
import { dateOf, type DayId, isDayId } from '../Day/Day.id.ts';
import { PlanRemoved } from '../Day/RemovePlan.command.ts';
import { isPersonId, mustOwn } from '../owned.ts';
import type { PersonId } from '../Person.id.ts';
import { BatchCalledOff } from './CallOffBatch.command.ts';
import { Cooking } from './Cooking.aggregate.ts';
import { ShoppingItemsRemoved } from './RemoveShoppingItem.command.ts';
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
    const isLeft = (slot: { readonly date: string; readonly mealType: string }) =>
      Arr.some(left, (plan) => plan.date === slot.date && plan.mealType === slot.mealType);
    const isForThem = ({ batchId, plannedFor }: ShoppingItem) =>
      (plannedFor !== null && isLeft(plannedFor)) ||
      (batchId !== null && Arr.some(left, (plan) => plan.batchId === batchId));
    const unbought = Arr.filter(shopping.state.items, (item) => !item.checked && isForThem(item));

    const { current } = cooking.state;
    const isOver =
      current !== null && Arr.some(left, (plan) => plan.batchId === current.id) && Arr.every(current.boxes, isLeft);
    return [
      ...Arr.map(left, ({ day, mealType }) => day.record(PlanRemoved.make({ mealType }))),
      ...(unbought.length === 0
        ? []
        : [shopping.record(ShoppingItemsRemoved.make({ itemIds: Arr.map(unbought, (item) => item.id) }))]),
      // Its boxes have just left the days, so there is none to look for.
      ...(isOver ? [cooking.record(BatchCalledOff.make({ batchId: current.id, dates: [] }))] : []),
    ];
  }),
}) {}
