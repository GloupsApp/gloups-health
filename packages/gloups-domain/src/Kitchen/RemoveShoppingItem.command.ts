import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { ItemId } from './ShoppingItem.ts';
import { ShoppingItemNotFound } from './ShoppingItemNotFound.rejection.ts';

/** Lines left the list, whoever took them off. */
export class ShoppingItemsRemoved extends Domain.Event('ShoppingItemsRemoved', {
  itemIds: Schema.Array(Schema.String),
}) {}

export class RemoveShoppingItem extends Domain.Command('RemoveShoppingItem', {
  middleware: [Session, Throttle],
  input: { person: PersonId, itemId: ItemId },
  events: [ShoppingItemsRemoved],
  rejects: [NotYours, ShoppingItemNotFound],
}) {}
