import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { ItemId } from './ShoppingItem.ts';
import { ShoppingItemNotFound } from './ShoppingItemNotFound.rejection.ts';

export class ShoppingItemChecked extends Domain.Event('ShoppingItemChecked', {
  itemId: Schema.String,
  checked: Schema.Boolean,
}) {}

/** Ticks a line, or takes the tick back. */
export class CheckShoppingItem extends Domain.Command('CheckShoppingItem', {
  middleware: [Session, Throttle],
  input: { person: PersonId, itemId: ItemId, checked: Schema.Boolean },
  events: [ShoppingItemChecked],
  rejects: [NotYours, ShoppingItemNotFound],
}) {}
