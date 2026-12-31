import * as Domain from '@alchemy.run/domain';

import { Attempt } from '../Day/limits.ts';
import { Lever } from '../rules/lever.ts';
import { TurnId } from './Turn.id.ts';
import { TurnClosed } from './TurnClosed.rejection.ts';

/** The habit of the week, in place of the one it had. */
export class LeverSet extends Domain.Event('LeverSet', { lever: Lever }) {}

/** Sets the lever a turn chose: only the server sends it, and a turn that is over sets nothing. */
export class SetLever extends Domain.Command('SetLever', {
  input: { turn: TurnId, attempt: Attempt, lever: Lever },
  events: [LeverSet],
  rejects: [TurnClosed],
}) {}
