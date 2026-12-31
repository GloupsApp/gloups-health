import * as Domain from '@alchemy.run/domain';

import { Attempt } from '../Day/limits.ts';
import { KitchenRunId } from './KitchenRun.id.ts';
import { RunFailure } from './Wish.ts';

export class RunFailed extends Domain.Event('RunFailed', { reason: RunFailure }) {}

/** No answer comes, and none follows. Only the server sends it. */
export class FailRun extends Domain.Command('FailRun', {
  input: { run: KitchenRunId, attempt: Attempt, reason: RunFailure },
  events: [RunFailed],
}) {}
