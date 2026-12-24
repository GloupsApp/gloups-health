import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Instant } from '../rules/calendar.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { WeighInNotFound } from './WeighInNotFound.rejection.ts';

export class WeighInDeleted extends Domain.Event('WeighInDeleted', { at: Instant }) {}

/**
 * Deletes a reading for good. Its instant is remembered: a reading from the
 * phone's health store, or a typed one the app copied there, would otherwise
 * come back with the next sync.
 */
export class DeleteWeighIn extends Domain.Command('DeleteWeighIn', {
  middleware: [Session, Throttle],
  input: { person: PersonId, at: Instant },
  events: [WeighInDeleted],
  rejects: [NotYours, WeighInNotFound],
}) {}
