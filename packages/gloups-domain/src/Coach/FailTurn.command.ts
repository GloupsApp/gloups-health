import * as Domain from '@alchemy.run/domain';

import { AiCode } from '../Ai/Failure.ts';
import { Attempt } from '../Day/limits.ts';
import { Unspent } from './FinishTurn.command.ts';
import { TurnId } from './Turn.id.ts';
import { TurnClosed } from './TurnClosed.rejection.ts';

/** No answer came. What the coach did to the journal before that stays done. */
export class TurnFailed extends Domain.Event('TurnFailed', { code: AiCode, unspent: Unspent }) {}

/** Ends the turn without an answer: only the server sends it. */
export class FailTurn extends Domain.Command('FailTurn', {
  input: { turn: TurnId, attempt: Attempt, code: AiCode },
  events: [TurnFailed],
  rejects: [TurnClosed],
}) {}
