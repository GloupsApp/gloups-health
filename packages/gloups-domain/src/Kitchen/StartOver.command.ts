import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { DayId } from '../Day/Day.id.ts';
import { PlanRemoved } from '../Day/RemovePlan.command.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { BatchCalledOff } from './CallOffBatch.command.ts';
import { ShoppingItemsRemoved } from './RemoveShoppingItems.command.ts';

/**
 * Starts a week over: nothing planned and not yet eaten is left on these days,
 * nor what was still to buy for it, nor a cooking session with no box left.
 */
export class StartOver extends Domain.Command('StartOver', {
  middleware: [Session, Throttle],
  input: {
    person: PersonId,
    days: Schema.Array(DayId).check(Schema.isMinLength(1), Schema.isMaxLength(14)),
  },
  events: [PlanRemoved, ShoppingItemsRemoved, BatchCalledOff],
  rejects: [NotYours],
}) {}
