import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { isPersonId, ownedView } from '../owned.ts';
import { Session } from '../Session.middleware.ts';
import { foldShopping, nothingToBuy, ShoppingState } from './Shopping.state.ts';
import { ShoppingList } from './ShoppingList.aggregate.ts';

/** The shopping list as its owner reads it, the pantry included. */
export class ShoppingSheet extends Domain.View('ShoppingSheet', {
  from: [ShoppingList],
  key: ShoppingList,
  middleware: [Session],
  rejects: [NotYours],
  state: ShoppingState,
  initial: nothingToBuy,
  evolve: foldShopping,
}) {}

export const ShoppingSheetLive = ShoppingSheet.toLayer(ownedView(isPersonId));
