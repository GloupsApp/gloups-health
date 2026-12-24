import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Instant } from '../rules/calendar.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';

/** Dated by the server, so the record does not depend on the phone's clock. */
export class HealthConsentGiven extends Domain.Event('HealthConsentGiven', {
  version: Schema.Int,
  givenAt: Instant,
}) {}

/** Agrees to have health data kept, in the words of this version of the text. */
export class GiveHealthConsent extends Domain.Command('GiveHealthConsent', {
  middleware: [Session, Throttle],
  input: { person: PersonId, version: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1000 })) },
  events: [HealthConsentGiven],
  rejects: [NotYours],
}) {}
