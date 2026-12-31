import * as Domain from '@alchemy.run/domain';

import { RunFailed } from './FailRun.command.ts';
import { KitchenRunId } from './KitchenRun.id.ts';

/** The deadline of a run, whichever attempt it is at. Scheduled by the server when it starts. */
export class ExpireRun extends Domain.Command('ExpireRun', {
  input: { run: KitchenRunId },
  events: [RunFailed],
}) {}
