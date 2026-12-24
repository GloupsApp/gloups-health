import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Kitchen } from '../rules/kitchen.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';

export class KitchenSet extends Domain.Event('KitchenSet', { kitchen: Kitchen }) {}

/** Says what the person cooks with, for whom, and what must never be on the plate. */
export class SetKitchen extends Domain.Command('SetKitchen', {
  middleware: [Session, Throttle],
  input: {
    person: PersonId,
    kitchen: Schema.Struct({
      ...Kitchen.fields,
      equipment: Kitchen.fields.equipment.check(Schema.isMaxLength(9)),
      household: Kitchen.fields.household.check(Schema.isBetween({ minimum: 1, maximum: 8 })),
      allergies: Kitchen.fields.allergies.check(Schema.isMaxLength(15)),
      dislikes: Kitchen.fields.dislikes.check(Schema.isMaxLength(200)),
    }),
  },
  events: [KitchenSet],
  rejects: [NotYours],
}) {}
