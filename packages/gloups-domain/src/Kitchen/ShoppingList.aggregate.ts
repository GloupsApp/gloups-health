import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Str from 'effect/String';

import { isPersonId, mustOwn } from '../owned.ts';
import { PersonId } from '../Person.id.ts';
import { normalizePantry } from '../rules/kitchen.ts';
import { linesToBuy } from '../rules/shopping.ts';
import { AddShoppingItem } from './AddShoppingItem.command.ts';
import { CheckShoppingItem, ShoppingItemChecked } from './CheckShoppingItem.command.ts';
import { ClearShopping } from './ClearShopping.command.ts';
import { DropLines } from './DropLines.command.ts';
import { RemoveShoppingItem, ShoppingItemsRemoved } from './RemoveShoppingItem.command.ts';
import { PantrySet, SetPantry } from './SetPantry.command.ts';
import { foldShopping, nothingToBuy, ShoppingState } from './Shopping.state.ts';
import { isListed, type PlannedFor, type ShoppingItem } from './ShoppingItem.ts';
import { ShoppingItemNotFound } from './ShoppingItemNotFound.rejection.ts';
import { ShoppingItemsAdded, ShoppingItemsJoined, StockUp } from './StockUp.command.ts';

/** Takes lines off, and says nothing when there are none. */
const without = (items: readonly ShoppingItem[]) =>
  items.length === 0 ? [] : [ShoppingItemsRemoved.make({ itemIds: Arr.map(items, (item) => item.id) })];

/** What was still to buy for the dish another now takes the place of. */
const replacedBy = (items: readonly ShoppingItem[], { date, mealType, title }: PlannedFor) =>
  Arr.filter(
    items,
    ({ checked, plannedFor }) =>
      !checked &&
      plannedFor !== null &&
      plannedFor.date === date &&
      plannedFor.mealType === mealType &&
      plannedFor.title !== title,
  );

interface Wanted {
  readonly plannedFor: PlannedFor | null;
  readonly weekId: string | null;
}

/** Whether a line on the list already buys what this meal or session needs. */
const isWaitingFor = (item: ShoppingItem, { plannedFor, weekId }: Wanted) => {
  if (item.checked) return false;
  if (weekId === null || item.plannedFor === null) return true;
  // Each meal of a week buys its own: another meal's line leaves with that meal, which the week may replace next.
  const { date, mealType } = item.plannedFor;
  return item.weekId !== weekId && date === plannedFor?.date && mealType === plannedFor.mealType;
};

/** What a person has to buy, and what they never have to. */
export class ShoppingList extends Domain.Aggregate('ShoppingList', {
  id: PersonId,
  state: ShoppingState,
  initial: nothingToBuy,
  commands: [AddShoppingItem, CheckShoppingItem, RemoveShoppingItem, ClearShopping, SetPantry, StockUp, DropLines],
  keyOf: (command) => command.person,
  invariants: {
    ALineIsThereOnce: ({ items }) =>
      Arr.every(items, (item, at) => !isListed({ items: Arr.take(items, at), itemId: item.id })),
  },
  decide: {
    AddShoppingItem: Effect.fn(function* ({ items }, { itemId, name, person, quantity }) {
      yield* mustOwn(person, isPersonId);
      if (isListed({ items, itemId })) return [];
      const typed = { plannedFor: null, usedFor: null, batchId: null, weekId: null };
      return [
        ShoppingItemsAdded.make({
          items: [{ id: itemId, name, quantity, alternative: null, checked: false, ...typed }],
        }),
      ];
    }),
    CheckShoppingItem: Effect.fn(function* ({ items }, { checked, itemId, person }) {
      yield* mustOwn(person, isPersonId);
      if (!isListed({ items, itemId })) return yield* ShoppingItemNotFound.make();
      const same = Arr.some(items, (item) => item.id === itemId && item.checked === checked);
      return same ? [] : [ShoppingItemChecked.make({ itemId, checked })];
    }),
    RemoveShoppingItem: Effect.fn(function* ({ items }, { itemId, person }) {
      yield* mustOwn(person, isPersonId);
      if (!isListed({ items, itemId })) return yield* ShoppingItemNotFound.make();
      return [ShoppingItemsRemoved.make({ itemIds: [itemId] })];
    }),
    ClearShopping: Effect.fn(function* ({ items }, { onlyChecked, person }) {
      yield* mustOwn(person, isPersonId);
      return without(Arr.filter(items, (item) => item.checked || !onlyChecked));
    }),
    SetPantry: Effect.fn(function* (_, { pantry, person }) {
      yield* mustOwn(person, isPersonId);
      return [PantrySet.make({ pantry: normalizePantry(pantry) })];
    }),
    StockUp: Effect.fn(function* ({ items, pantry }, { batchId, lines, person, plannedFor, weekId }, { commandId }) {
      yield* mustOwn(person, isPersonId);
      // Taken off here and not by `DroppingLines` alone, which comes by later: what both dishes need would go with them.
      const replaced = plannedFor === null ? [] : replacedBy(items, plannedFor);
      const waiting = Arr.filter(
        items,
        (item) => !Arr.contains(replaced, item) && isWaitingFor(item, { plannedFor, weekId }),
      );
      const names = Arr.map(waiting, (item) => item.name);
      // Named by their place in the command, so the phone that predicts it gives them the same names.
      const said = Arr.map(lines, (line, at) => ({ ...line, id: `${commandId}.${at}` }));
      const fresh = Arr.filter(linesToBuy(said, names, pantry), ({ id }) => !isListed({ items, itemId: id }));
      const added = Arr.map(fresh, (line) => ({ ...line, checked: false, plannedFor, batchId, weekId }));
      const events = [...without(replaced), ...(added.length === 0 ? [] : [ShoppingItemsAdded.make({ items: added })])];
      if (batchId === null) return events;

      const needed = linesToBuy(lines, [], pantry);
      const joined = Arr.flatMap(waiting, (item) =>
        Arr.flatMap(
          Arr.take(
            Arr.filter(needed, (line) => Str.toLowerCase(line.name) === Str.toLowerCase(item.name)),
            1,
          ),
          ({ usedFor }) => [{ itemId: item.id, usedFor }],
        ),
      );
      return joined.length === 0 ? events : [...events, ShoppingItemsJoined.make({ batchId, joined })];
    }),
    DropLines: ({ items }, { plannedFor }) => without(replacedBy(items, plannedFor)),
  },
  evolve: foldShopping,
}) {}
