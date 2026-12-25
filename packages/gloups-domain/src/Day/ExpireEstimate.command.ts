import * as Domain from '@alchemy.run/domain';

import { DayId } from './Day.id.ts';
import { EstimateFailed } from './FailEstimate.command.ts';
import { Id } from './limits.ts';

/** The deadline of a reading, whichever run it is at. Scheduled by the server when the reading starts. */
export class ExpireEstimate extends Domain.Command('ExpireEstimate', {
  input: { day: DayId, readingId: Id },
  events: [EstimateFailed],
}) {}
