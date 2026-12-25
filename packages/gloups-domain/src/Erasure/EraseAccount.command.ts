import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';

export class ErasureAsked extends Domain.Event('ErasureAsked', {}) {}

/** Forgets a person: their account at once, then every meal, weight, photo and word they left. */
export class EraseAccount extends Domain.Command('EraseAccount', {
  middleware: [Session, Throttle],
  input: { person: PersonId },
  events: [ErasureAsked],
  rejects: [NotYours],
}) {}
