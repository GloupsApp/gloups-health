import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { ItemId } from './ShoppingItem.ts';

/** Lines left the list, whoever took them off. */
export class ShoppingItemsRemoved extends Domain.Event('ShoppingItemsRemoved', {
  itemIds: Schema.Array(Schema.String),
}) {}

/** The most lines one command takes off. */
export const MAX_REMOVED = 1_000;

/**
 * Takes lines off: one, those that are ticked, or all of them. They are named
 * as they were on the screen, so what another phone added since stays. A line
 * already gone is the outcome wanted.
 */
export class RemoveShoppingItems extends Domain.Command('RemoveShoppingItems', {
  middleware: [Session, Throttle],
  input: {
    person: PersonId,
    itemIds: Schema.Array(ItemId).check(Schema.isMinLength(1), Schema.isMaxLength(MAX_REMOVED)),
  },
  events: [ShoppingItemsRemoved],
  rejects: [NotYours],
}) {}
