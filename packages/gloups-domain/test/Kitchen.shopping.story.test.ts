import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Str from 'effect/String';

import { MealPlanned, PlanMeal } from '../src/Day/PlanMeal.command.ts';
import { AddShoppingItem } from '../src/Kitchen/AddShoppingItem.command.ts';
import { CheckShoppingItem, ShoppingItemChecked } from '../src/Kitchen/CheckShoppingItem.command.ts';
import { DropLines } from '../src/Kitchen/DropLines.command.ts';
import { fittedLines, fittedPlan } from '../src/Kitchen/fitted.ts';
import { RemoveShoppingItems, ShoppingItemsRemoved } from '../src/Kitchen/RemoveShoppingItems.command.ts';
import { ChangePantry, PantrySet } from '../src/Kitchen/ChangePantry.command.ts';
import type { ShoppingState } from '../src/Kitchen/Shopping.state.ts';
import type { ShoppingItem } from '../src/Kitchen/ShoppingItem.ts';
import { ShoppingItemNotFound } from '../src/Kitchen/ShoppingItemNotFound.rejection.ts';
import { ShoppingSheet } from '../src/Kitchen/ShoppingSheet.view.ts';
import { ShoppingItemsAdded, ShoppingItemsJoined, StockUp } from '../src/Kitchen/StockUp.command.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { planOf } from '../src/rules/planned.ts';
import { asAlex, asSam, day, monday, sam } from './Day.fixtures.ts';
import { shopping, story } from './Kitchen.fixtures.ts';

const line = (name: string, quantity: string | null = null) => ({ name, quantity, alternative: null, usedFor: null });
const dinner = { date: '2026-12-21', mealType: 'dinner', title: 'Cod, rice' } as const;
const cod = {
  person: sam,
  lines: [line('Cod', '2 filets'), line('Lemon')],
  plannedFor: dinner,
  batchId: null,
  weekId: null,
};
const item = (said: Partial<ShoppingItem> & Pick<ShoppingItem, 'id' | 'name'>): ShoppingItem => ({
  quantity: null,
  alternative: null,
  checked: false,
  plannedFor: null,
  usedFor: null,
  batchId: null,
  weekId: null,
  ...said,
});
const added = (...items: readonly ShoppingItem[]) => ShoppingItemsAdded.make({ items });
/** What `StockUp` adds under this command id. */
const codAdded = (commandId: string, said: Partial<ShoppingItem> = {}) =>
  added(
    item({ id: `${commandId}.0`, name: 'Cod', quantity: '2 filets', plannedFor: dinner, ...said }),
    item({ id: `${commandId}.1`, name: 'Lemon', plannedFor: dinner, ...said }),
  );
const names = (list: ShoppingState) => Arr.map(list.items, ({ name }) => name);
const lists = (...expected: readonly string[]) =>
  Story.view(ShoppingSheet, shopping, (sheet) => {
    expect(names(sheet)).toEqual(expected);
  });

describe('the shopping list', () => {
  it.effect('takes a line typed by hand, once', () =>
    story(
      asSam,
      Story.when(AddShoppingItem.make({ person: sam, itemId: 'i-1', name: 'Parsley', quantity: null })),
      Story.then(shopping, added(item({ id: 'i-1', name: 'Parsley' }))),
      Story.when(AddShoppingItem.make({ person: sam, itemId: 'i-1', name: 'Parsley', quantity: null })),
      Story.then(shopping),
      Story.when(AddShoppingItem.make({ person: sam, itemId: 'i-2', name: 'Parsley', quantity: '1' })),
      Story.then(shopping, added(item({ id: 'i-2', name: 'Parsley', quantity: '1' }))),
      lists('Parsley', 'Parsley'),
    ),
  );

  it.effect('takes what a planned meal needs, once', () =>
    story(
      asSam,
      Story.when(StockUp.make(cod), { commandId: 'c-1' }),
      Story.then(shopping, codAdded('c-1')),
      Story.when(StockUp.make(cod), { commandId: 'c-2' }),
      Story.then(shopping),
      // Once bought, it is no longer waiting.
      Story.when(CheckShoppingItem.make({ person: sam, itemId: 'c-1.0', checked: true })),
      Story.when(StockUp.make(cod), { commandId: 'c-3' }),
      Story.then(
        shopping,
        ShoppingItemChecked.make({ itemId: 'c-1.0', checked: true }),
        added(item({ id: 'c-3.0', name: 'Cod', quantity: '2 filets', plannedFor: dinner })),
      ),
    ),
  );

  it.effect('leaves out what is always at home, and names the others by their place', () =>
    story(
      asSam,
      Story.when(ChangePantry.make({ person: sam, add: [' Riz', 'riz', 'Sel'], remove: [] })),
      Story.then(shopping, PantrySet.make({ pantry: ['riz', 'sel'] })),
      Story.when(StockUp.make({ ...cod, lines: [line('Riz basmati'), line('Cod')] }), { commandId: 'c-1' }),
      Story.then(shopping, added(item({ id: 'c-1.1', name: 'Cod', plannedFor: dinner }))),
    ),
  );

  it.effect('keeps what another phone said is always at home', () =>
    story(
      asSam,
      Story.when(ChangePantry.make({ person: sam, add: ['Sel'], remove: [] })),
      Story.when(ChangePantry.make({ person: sam, add: ['Farine'], remove: [] })),
      Story.when(ChangePantry.make({ person: sam, add: ['Huile'], remove: [' SEL '] })),
      Story.then(
        shopping,
        PantrySet.make({ pantry: ['sel'] }),
        PantrySet.make({ pantry: ['sel', 'farine'] }),
        PantrySet.make({ pantry: ['farine', 'huile'] }),
      ),
    ),
  );

  it.effect('buys for each meal of one week, but not again for the next', () =>
    story(
      asSam,
      Story.when(StockUp.make({ ...cod, weekId: 'w-1' }), { commandId: 'c-1' }),
      Story.when(StockUp.make({ ...cod, weekId: 'w-1' }), { commandId: 'c-2' }),
      Story.then(shopping, codAdded('c-1', { weekId: 'w-1' }), codAdded('c-2', { weekId: 'w-1' })),
      Story.when(StockUp.make({ ...cod, weekId: 'w-2' }), { commandId: 'c-3' }),
      Story.then(shopping),
    ),
  );

  it.effect('says of a line already waiting that a cooking session needs it too', () =>
    story(
      asSam,
      Story.given(
        shopping,
        added(
          item({ id: 'i-1', name: 'Cod', plannedFor: dinner }),
          item({ id: 'i-2', name: 'Lemon', checked: true }),
        ),
      ),
      Story.when(
        StockUp.make({
          ...cod,
          lines: [
            { ...line('cod'), usedFor: 'Fish pie' },
            { ...line('Lemon'), usedFor: 'Fish pie, tart' },
          ],
          plannedFor: null,
          batchId: 'b-1',
        }),
        { commandId: 'c-1' },
      ),
      Story.then(
        shopping,
        added(item({ id: 'c-1.1', name: 'Lemon', usedFor: 'Fish pie, tart', batchId: 'b-1' })),
        ShoppingItemsJoined.make({ batchId: 'b-1', joined: [{ itemId: 'i-1', usedFor: 'Fish pie' }] }),
      ),
      Story.view(ShoppingSheet, shopping, (sheet) => {
        expect(sheet.items[0]).toEqual(item({ id: 'i-1', name: 'Cod', usedFor: 'Fish pie', batchId: 'b-1' }));
      }),
      // The session still needs it once another dish is planned there.
      Story.when(DropLines.make({ person: sam, plannedFor: { ...dinner, title: 'Soup' } })),
      Story.then(shopping),
    ),
  );

  it.effect('ticks a line, takes the tick back, and takes off the lines that were named', () =>
    story(
      asSam,
      Story.when(StockUp.make(cod), { commandId: 'c-1' }),
      Story.then(shopping, codAdded('c-1')),
      Story.when(CheckShoppingItem.make({ person: sam, itemId: 'c-1.0', checked: true })),
      Story.then(shopping, ShoppingItemChecked.make({ itemId: 'c-1.0', checked: true })),
      Story.when(CheckShoppingItem.make({ person: sam, itemId: 'c-1.0', checked: true })),
      Story.then(shopping),
      Story.when(CheckShoppingItem.make({ person: sam, itemId: 'c-1.1', checked: true })),
      Story.when(CheckShoppingItem.make({ person: sam, itemId: 'c-1.1', checked: false })),
      Story.then(
        shopping,
        ShoppingItemChecked.make({ itemId: 'c-1.1', checked: true }),
        ShoppingItemChecked.make({ itemId: 'c-1.1', checked: false }),
      ),
      Story.when(RemoveShoppingItems.make({ person: sam, itemIds: ['c-1.0'] })),
      Story.then(shopping, ShoppingItemsRemoved.make({ itemIds: ['c-1.0'] })),
      // Taken off on another phone already: only what is left goes, and nothing is refused.
      Story.when(RemoveShoppingItems.make({ person: sam, itemIds: ['c-1.0', 'c-1.1'] })),
      Story.then(shopping, ShoppingItemsRemoved.make({ itemIds: ['c-1.1'] })),
      Story.when(RemoveShoppingItems.make({ person: sam, itemIds: ['c-1.0', 'c-1.1'] })),
      Story.then(shopping),
      lists(),
    ),
  );

  it.effect('is told of a line that is gone only when it was still to buy', () =>
    story(
      asSam,
      Story.given(shopping, added(item({ id: 'i-1', name: 'Parsley' }))),
      Story.when(RemoveShoppingItems.make({ person: sam, itemIds: ['i-1'] })),
      Story.then(shopping, ShoppingItemsRemoved.make({ itemIds: ['i-1'] })),
      Story.when(CheckShoppingItem.make({ person: sam, itemId: 'i-1', checked: true })),
      Story.then(shopping),
      Story.when(CheckShoppingItem.make({ person: sam, itemId: 'i-1', checked: false })),
      Story.rejected(ShoppingItemNotFound.make()),
    ),
  );

  it.effect('buys for the dish that takes the place of another what they both need', () => {
    const rice = { ...cod, lines: [line('Rice'), line('Cod')], plannedFor: { ...dinner, title: 'Cod rice' } };
    const [before, after] = [rice.plannedFor, { ...dinner, title: 'Salmon rice' }];
    const salmon = { ...rice, lines: [line('rice'), line('Salmon')], plannedFor: after };
    return story(
      asSam,
      Story.when(StockUp.make(rice), { commandId: 'c-1' }),
      Story.then(
        shopping,
        added(
          item({ id: 'c-1.0', name: 'Rice', plannedFor: before }),
          item({ id: 'c-1.1', name: 'Cod', plannedFor: before }),
        ),
      ),
      Story.when(CheckShoppingItem.make({ person: sam, itemId: 'c-1.1', checked: true })),
      Story.then(shopping, ShoppingItemChecked.make({ itemId: 'c-1.1', checked: true })),
      // `DroppingLines` has not come by yet: the rice of the dish before is still there.
      Story.when(StockUp.make(salmon), { commandId: 'c-2' }),
      Story.then(
        shopping,
        ShoppingItemsRemoved.make({ itemIds: ['c-1.0'] }),
        added(
          item({ id: 'c-2.0', name: 'rice', plannedFor: after }),
          item({ id: 'c-2.1', name: 'Salmon', plannedFor: after }),
        ),
      ),
      // It comes late, and finds nothing to take off.
      Story.when(DropLines.make({ person: sam, plannedFor: after })),
      Story.then(shopping),
      lists('Cod', 'rice', 'Salmon'),
    );
  });

  it.effect('buys for a second week on the same moments what the first one needs too', () => {
    const slots = [{ ...dinner, mealType: 'lunch' }, dinner] as const;
    const bought = (weekId: string, title: string) =>
      Arr.map(slots, (slot) =>
        added(item({ id: `${weekId}-${slot.mealType}.0`, name: 'Rice', plannedFor: { ...slot, title }, weekId })),
      );
    const week = (weekId: string, title: string) =>
      Arr.map(slots, (slot) =>
        Story.when(StockUp.make({ ...cod, lines: [line('Rice')], plannedFor: { ...slot, title }, weekId }), {
          commandId: `${weekId}-${slot.mealType}`,
        }),
      );
    return story(
      asSam,
      ...week('w-1', 'Cod'),
      Story.then(shopping, ...bought('w-1', 'Cod')),
      ...week('w-2', 'Salmon'),
      Story.then(
        shopping,
        ...Arr.flatMap(bought('w-2', 'Salmon'), (lines, at) => [
          ShoppingItemsRemoved.make({ itemIds: [`w-1-${slots[at]?.mealType}.0`] }),
          lines,
        ]),
      ),
    );
  });

  it.effect('drops what was still to buy for a dish once another takes its place', () => {
    const plan = (title: string) => fittedPlan(planOf({ title, totalKcal: 500 }));
    const planned = (title: string) =>
      MealPlanned.make({ plan: { ...planOf({ title, totalKcal: 500 }), mealType: 'dinner' } });
    return story(
      asSam,
      Story.given(day, planned('Cod, rice')),
      Story.given(
        shopping,
        codAdded('c-1'),
        ShoppingItemChecked.make({ itemId: 'c-1.0', checked: true }),
        added(
          item({ id: 'i-1', name: 'Milk', plannedFor: { ...dinner, mealType: 'lunch' } }),
          item({ id: 'i-2', name: 'Bread' }),
        ),
      ),
      Story.when(PlanMeal.make({ day: monday, mealType: 'dinner', plan: plan('Cod, rice') })),
      Story.then(day, planned('Cod, rice')),
      Story.then(shopping),
      Story.when(PlanMeal.make({ day: monday, mealType: 'dinner', plan: plan('Soup') })),
      Story.then(day, planned('Soup')),
      // What is in the basket already is bought, whatever it was for.
      Story.then(shopping, ShoppingItemsRemoved.make({ itemIds: ['c-1.1'] })),
      lists('Cod', 'Milk', 'Bread'),
    );
  });

  it.effect('belongs to one person', () =>
    story(
      asAlex,
      ...Arr.flatMap(
        [
          AddShoppingItem.make({ person: sam, itemId: 'i-1', name: 'Parsley', quantity: null }),
          CheckShoppingItem.make({ person: sam, itemId: 'i-1', checked: true }),
          RemoveShoppingItems.make({ person: sam, itemIds: ['i-1'] }),
          ChangePantry.make({ person: sam, add: [], remove: [] }),
          StockUp.make(cod),
        ],
        (command) => [Story.when(command), Story.rejected(NotYours.make())],
      ),
    ),
  );
});

describe('what a model says', () => {
  it('is cut to what the commands accept', () => {
    const long = Str.repeat('x', 5_000);
    const said = { name: long, quantity: long, alternative: long };
    const plan = fittedPlan({
      ...planOf({ title: long, totalKcal: 1e12, proteinG: 1e308, carbG: 1e308, fatG: 1e308, fiberG: 1e308 }),
      ingredients: Arr.makeBy(120, () => said),
      steps: Arr.makeBy(120, () => long),
      description: long,
      note: long,
    });
    expect(() => PlanMeal.make({ day: monday, mealType: 'dinner', plan })).not.toThrow();
    const lines = fittedLines(Arr.makeBy(120, () => ({ ...said, usedFor: long })));
    expect(() => StockUp.make({ ...cod, lines })).not.toThrow();
  });

  it('names no dish whose name comes to nothing', () => {
    const [bought] = fittedLines([{ ...line('Rice'), usedFor: '' }]);
    expect(bought?.usedFor).toBeNull();
  });
});
