import * as Domain from '@alchemy.run/domain';

import { PersonId } from '../Person.id.ts';
import { ShoppingItemsRemoved } from './RemoveShoppingItems.command.ts';
import { PlannedFor } from './ShoppingItem.ts';

/** This dish is now planned there: what was still to buy for another goes. Only the server sends it. */
export class DropLines extends Domain.Command('DropLines', {
  input: { person: PersonId, plannedFor: PlannedFor },
  events: [ShoppingItemsRemoved],
}) {}
