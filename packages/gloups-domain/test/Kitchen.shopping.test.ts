import { expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Context from 'effect/Context';
import * as DateTime from 'effect/DateTime';
import * as Schema from 'effect/Schema';

import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { AddShoppingItem } from '../src/Kitchen/AddShoppingItem.command.ts';
import { CheckShoppingItem } from '../src/Kitchen/CheckShoppingItem.command.ts';
import { nothingToBuy, type ShoppingState } from '../src/Kitchen/Shopping.state.ts';
import { ShoppingList } from '../src/Kitchen/ShoppingList.aggregate.ts';
import { StockUp } from '../src/Kitchen/StockUp.command.ts';
import { inPantry } from '../src/rules/aisle.ts';
import { sam } from './Day.fixtures.ts';
import { now } from './Kitchen.fixtures.ts';

const Few = Schema.Literals(['0', '1', '2']);
const Step = Schema.Union([
  Schema.TaggedStruct('Add', { itemId: Schema.Literals(['c-0.0', 'c-1.1', 'i-1']) }),
  Schema.TaggedStruct('Check', { at: Schema.Literals([0, 1, 2]), checked: Schema.Boolean }),
  Schema.TaggedStruct('StockUp', {
    /** A few of them, so one comes again as if its receipt was gone. */
    command: Few,
    names: Schema.Array(Schema.Literals(['Rice', 'rice', 'Cod', 'Lemon'])).check(Schema.isMaxLength(4)),
    batchId: Schema.NullOr(Few),
    weekId: Schema.NullOr(Few),
  }),
]);

const context = Context.make(CurrentPerson, { personId: sam });

const commandOf = (step: typeof Step.Type, { items }: ShoppingState) => {
  switch (step._tag) {
    case 'Add':
      return AddShoppingItem.make({ person: sam, itemId: step.itemId, name: 'Typed', quantity: null });
    case 'Check':
      return CheckShoppingItem.make({ person: sam, itemId: items[step.at]?.id ?? 'none', checked: step.checked });
    case 'StockUp': {
      const lines = Arr.map(step.names, (name) => ({ name, quantity: null, alternative: null, usedFor: null }));
      return StockUp.make({ person: sam, lines, plannedFor: null, batchId: step.batchId, weekId: step.weekId });
    }
  }
};

it.prop(
  'a list holds each line once and nothing that is at home, whatever is sent to it',
  [Schema.Array(Step).check(Schema.isMaxLength(12))],
  ([steps]) => {
    const pantry = ['lemon'];
    let state: ShoppingState = { ...nothingToBuy, pantry };
    for (const step of steps) {
      const commandId = step._tag === 'StockUp' ? `c-${step.command}` : 'typed';
      const options = { now: DateTime.makeUnsafe(now), context, commandId };
      const outcome = ShoppingList.predict(state, commandOf(step, state), options);
      if (outcome._tag === 'Unpredictable') expect.unreachable('a command could not be decided');
      if (outcome._tag === 'Accepted') state = outcome.state;
      const ids = Arr.map(state.items, ({ id }) => id);
      expect(Arr.dedupe(ids)).toEqual(ids);
      expect(Arr.filter(state.items, ({ name }) => inPantry(name, pantry))).toEqual([]);
    }
  },
  { arbitrary: { runs: 1000 } },
);
