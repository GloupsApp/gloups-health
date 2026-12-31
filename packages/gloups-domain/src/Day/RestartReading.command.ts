import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { DayId } from './Day.id.ts';
import { Attempt, Id } from './limits.ts';

export class ReadingRestarted extends Domain.Event('ReadingRestarted', {
  readingId: Schema.String,
  attempt: Schema.Int,
}) {}

/**
 * The foods shown so far no longer stand. A run sends it first, with a number
 * above the last, which shuts out whatever the run before still sends; and
 * again when the model starts its answer over. Only the server sends it.
 */
export class RestartReading extends Domain.Command('RestartReading', {
  input: { day: DayId, readingId: Id, attempt: Attempt },
  events: [ReadingRestarted],
}) {}
