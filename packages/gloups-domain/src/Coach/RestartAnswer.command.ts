import * as Domain from '@alchemy.run/domain';

import { Attempt } from '../Day/limits.ts';
import { TurnId } from './Turn.id.ts';
import { TurnClosed } from './TurnClosed.rejection.ts';

/** What was written so far is not the answer. */
export class AnswerRestarted extends Domain.Event('AnswerRestarted', {}) {}

/** Withdraws what was said before a tool: only the server sends it. */
export class RestartAnswer extends Domain.Command('RestartAnswer', {
  input: { turn: TurnId, attempt: Attempt },
  events: [AnswerRestarted],
  rejects: [TurnClosed],
}) {}
