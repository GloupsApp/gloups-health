import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { Id } from '../Day/limits.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { ShoppingItemsAdded } from './StockUp.command.ts';

/** Adds a line typed by hand, even when the list has one of that name: the person asked for it. */
export class AddShoppingItem extends Domain.Command('AddShoppingItem', {
  middleware: [Session, Throttle],
  input: {
    person: PersonId,
    /** Made by the phone, so a line added offline can be ticked before the server hears of it. */
    itemId: Id,
    name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80)),
    quantity: Schema.NullOr(Schema.String.check(Schema.isMaxLength(40))),
  },
  events: [ShoppingItemsAdded],
  rejects: [NotYours],
}) {}
