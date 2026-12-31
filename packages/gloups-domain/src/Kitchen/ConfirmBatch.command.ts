import * as Domain from '@alchemy.run/domain';

import { Id } from '../Day/limits.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Language } from '../rules/language.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { BatchNotFound } from './BatchNotFound.rejection.ts';
import { CookingSession } from './CookingSession.ts';

/** The person said yes: the boxes join the days, and the shopping the list. */
export class BatchConfirmed extends Domain.Event('BatchConfirmed', {
  batch: CookingSession,
  /** What the person reads: the lids of the boxes are written in it. */
  language: Language,
}) {}

export class ConfirmBatch extends Domain.Command('ConfirmBatch', {
  middleware: [Session, Throttle],
  input: { person: PersonId, batchId: Id, language: Language },
  events: [BatchConfirmed],
  rejects: [NotYours, BatchNotFound],
}) {}
