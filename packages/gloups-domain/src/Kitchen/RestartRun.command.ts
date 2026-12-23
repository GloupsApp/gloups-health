import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { Attempt } from '../Day/limits.ts';
import { KitchenRunId } from './KitchenRun.id.ts';

export class RunRestarted extends Domain.Event('RunRestarted', { attempt: Schema.Int }) {}

/** The model is asked, or asked again: what it wrote no longer stands, but for a week's meals. Only the server sends it. */
export class RestartRun extends Domain.Command('RestartRun', {
  input: { run: KitchenRunId, attempt: Attempt },
  events: [RunRestarted],
}) {}
