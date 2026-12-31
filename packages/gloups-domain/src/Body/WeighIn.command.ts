import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { GivenInstant, Instant } from '../rules/calendar.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';

/** What a scale can plausibly say of a person. */
export const Kg = Schema.Finite.check(Schema.isBetween({ minimum: 20, maximum: 400 }));

/** A reading the person typed. It replaces the one at the same instant. */
export class WeighedIn extends Domain.Event('WeighedIn', { at: Instant, kg: Schema.Finite }) {}

export class WeighIn extends Domain.Command('WeighIn', {
  middleware: [Session, Throttle],
  input: { person: PersonId, at: GivenInstant, kg: Kg },
  events: [WeighedIn],
  rejects: [NotYours],
}) {}
