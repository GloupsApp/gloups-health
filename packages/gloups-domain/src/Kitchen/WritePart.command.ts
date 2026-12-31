import * as Domain from '@alchemy.run/domain';

import { Attempt } from '../Day/limits.ts';
import { KitchenRunId } from './KitchenRun.id.ts';
import { Part } from './Wish.ts';

export class PartWritten extends Domain.Event('PartWritten', { part: Part }) {}

/** One more meal or dish is written. It records nothing once the run is over. Only the server sends it. */
export class WritePart extends Domain.Command('WritePart', {
  input: { run: KitchenRunId, attempt: Attempt, part: Part },
  events: [PartWritten],
}) {}
