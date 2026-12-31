import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Kitchen, KitchenChange } from '../rules/kitchen.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';

export class KitchenSet extends Domain.Event('KitchenSet', { kitchen: Kitchen }) {}

/** Changes what the person cooks with, for whom, or what must never be on the plate. */
export class ChangeKitchen extends Domain.Command('ChangeKitchen', {
  middleware: [Session, Throttle],
  input: { person: PersonId, change: KitchenChange },
  events: [KitchenSet],
  rejects: [NotYours],
}) {}
