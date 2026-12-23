import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { DayId } from './Day.id.ts';
import { Attempt, Id } from './limits.ts';
import { ReadingFailure } from './Reading.ts';

/** The reading stays on the day, so the person sees it whenever they come back. */
export class EstimateFailed extends Domain.Event('EstimateFailed', {
  readingId: Schema.String,
  reason: ReadingFailure,
}) {}

/** Nothing came of this run, and none follows. Only the server sends it. */
export class FailEstimate extends Domain.Command('FailEstimate', {
  input: { day: DayId, readingId: Id, attempt: Attempt, reason: ReadingFailure },
  events: [EstimateFailed],
}) {}
