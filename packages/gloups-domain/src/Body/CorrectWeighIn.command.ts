import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Instant } from '../rules/calendar.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { Kg } from './WeighIn.command.ts';
import { WeighInNotFound } from './WeighInNotFound.rejection.ts';

export class WeighInCorrected extends Domain.Event('WeighInCorrected', { at: Instant, kg: Schema.Finite }) {}

/** Puts a reading right. It is the person's word from then on, so a sync no longer overwrites it. */
export class CorrectWeighIn extends Domain.Command('CorrectWeighIn', {
  middleware: [Session, Throttle],
  input: { person: PersonId, at: Instant, kg: Kg },
  events: [WeighInCorrected],
  rejects: [NotYours, WeighInNotFound],
}) {}
