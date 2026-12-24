import * as Arr from 'effect/Array';
import * as Schema from 'effect/Schema';

import type { ShoppingItemChecked } from './CheckShoppingItem.command.ts';
import type { ShoppingItemsRemoved } from './RemoveShoppingItems.command.ts';
import type { PantrySet } from './ChangePantry.command.ts';
import { ShoppingItem } from './ShoppingItem.ts';
import type { ShoppingItemsAdded, ShoppingItemsJoined } from './StockUp.command.ts';

/** What is to buy, oldest line first, and what is always at home. The aggregate decides on it and `ShoppingSheet` shows it. */
export const ShoppingState = Schema.Struct({
  items: Schema.Array(ShoppingItem),
  /** Tidied by `normalizePantry`. Only this list reads it: what is at home is never bought. */
  pantry: Schema.Array(Schema.String),
});
export type ShoppingState = typeof ShoppingState.Type;

export const nothingToBuy: ShoppingState = { items: [], pantry: [] };

/** One fold for the aggregate, its view, and the phone that predicts it. */
export const foldShopping = {
  ShoppingItemsAdded: (list: ShoppingState, { items }: ShoppingItemsAdded): ShoppingState => ({
    ...list,
    items: [...list.items, ...items],
  }),
  ShoppingItemsJoined: (list: ShoppingState, { batchId, joined }: ShoppingItemsJoined): ShoppingState => ({
    ...list,
    items: Arr.map(list.items, (item) =>
      Arr.reduce(joined, item, (line, one) =>
        // The session needs it now, whatever becomes of the meal it was first bought for.
        one.itemId === line.id ? { ...line, batchId, usedFor: one.usedFor, plannedFor: null } : line,
      ),
    ),
  }),
  ShoppingItemChecked: (list: ShoppingState, { checked, itemId }: ShoppingItemChecked): ShoppingState => ({
    ...list,
    items: Arr.map(list.items, (item) => (item.id === itemId ? { ...item, checked } : item)),
  }),
  ShoppingItemsRemoved: (list: ShoppingState, { itemIds }: ShoppingItemsRemoved): ShoppingState => ({
    ...list,
    items: Arr.filter(list.items, (item) => !Arr.contains(itemIds, item.id)),
  }),
  PantrySet: (list: ShoppingState, { pantry }: PantrySet): ShoppingState => ({ ...list, pantry }),
};
