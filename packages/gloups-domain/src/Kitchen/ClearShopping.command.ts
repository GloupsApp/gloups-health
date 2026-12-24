import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { ShoppingItemsRemoved } from './RemoveShoppingItem.command.ts';

/** Empties the list, or takes off what is ticked. Only the person does it, never a timer. */
export class ClearShopping extends Domain.Command('ClearShopping', {
  middleware: [Session, Throttle],
  input: { person: PersonId, onlyChecked: Schema.Boolean },
  events: [ShoppingItemsRemoved],
  rejects: [NotYours],
}) {}
