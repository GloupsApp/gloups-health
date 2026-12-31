import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { KitchenRunId } from './KitchenRun.id.ts';

export class RunCancelled extends Domain.Event('RunCancelled', {
  /** Whether it was stopped before anything was written: its question is then given back. */
  unread: Schema.Boolean,
}) {}

/** Stops the model. What it wrote stays to be read, and the meals it planned stay planned. */
export class CancelRun extends Domain.Command('CancelRun', {
  middleware: [Session, Throttle],
  input: { run: KitchenRunId },
  events: [RunCancelled],
  rejects: [NotYours],
}) {}
