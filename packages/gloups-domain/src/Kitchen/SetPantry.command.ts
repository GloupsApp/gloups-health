import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';

export class PantrySet extends Domain.Event('PantrySet', { pantry: Schema.Array(Schema.String) }) {}

/** Says what is always at home, so it is never bought: "riz", "huile d'olive". */
export class SetPantry extends Domain.Command('SetPantry', {
  middleware: [Session, Throttle],
  input: {
    person: PersonId,
    pantry: Schema.Array(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40))).check(
      Schema.isMaxLength(80),
    ),
  },
  events: [PantrySet],
  rejects: [NotYours],
}) {}
