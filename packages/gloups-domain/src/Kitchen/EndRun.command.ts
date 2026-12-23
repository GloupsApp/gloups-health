import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { Attempt } from '../Day/limits.ts';
import { KitchenRunId } from './KitchenRun.id.ts';

const Outcome = Schema.Literals(['done', 'full']);

/** The answer is whole, or there was no room to ask for one. */
export class RunEnded extends Domain.Event('RunEnded', { outcome: Outcome }) {}

/** Only the server sends it. */
export class EndRun extends Domain.Command('EndRun', {
  input: { run: KitchenRunId, attempt: Attempt, outcome: Outcome },
  events: [RunEnded],
}) {}
