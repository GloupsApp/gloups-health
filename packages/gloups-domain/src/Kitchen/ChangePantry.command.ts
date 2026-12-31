import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { MAX_PANTRY } from '../rules/kitchen.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';

export class PantrySet extends Domain.Event('PantrySet', { pantry: Schema.Array(Schema.String) }) {}

const Words = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(40)).pipe(
  Schema.Array,
  Schema.check(Schema.isMaxLength(MAX_PANTRY)),
);

/**
 * Says what is always at home from now on, or no longer, so it is never bought:
 * "riz", "huile d'olive". It says what changes, not all there is: another phone
 * may have said something else meanwhile.
 */
export class ChangePantry extends Domain.Command('ChangePantry', {
  middleware: [Session, Throttle],
  input: { person: PersonId, add: Words, remove: Words },
  events: [PantrySet],
  rejects: [NotYours],
}) {}
