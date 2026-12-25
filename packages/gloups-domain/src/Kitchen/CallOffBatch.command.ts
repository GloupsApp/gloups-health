import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { Id } from '../Day/limits.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { BatchNotFound } from './BatchNotFound.rejection.ts';

export class BatchCalledOff extends Domain.Event('BatchCalledOff', {
  batchId: Schema.String,
  /** The days its boxes may still be on: none for a proposal, whose boxes were never put anywhere. */
  dates: Schema.Array(Schema.String),
}) {}

/** Throws a proposal away, or calls a session off: the boxes not yet eaten leave the days, the shopping stays. */
export class CallOffBatch extends Domain.Command('CallOffBatch', {
  middleware: [Session, Throttle],
  input: { person: PersonId, batchId: Id },
  events: [BatchCalledOff],
  rejects: [NotYours, BatchNotFound],
}) {}
