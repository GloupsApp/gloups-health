import * as Domain from '@alchemy.run/domain';

import { Attempt } from '../Day/limits.ts';
import { TurnId } from './Turn.id.ts';
import { TurnClosed } from './TurnClosed.rejection.ts';

/** A run is answering. What an earlier one had written goes; what it did to the journal stays. */
export class AnswerBegan extends Domain.Event('AnswerBegan', { attempt: Attempt }) {}

/** Takes the turn for the next run: only the server sends it. */
export class BeginAnswer extends Domain.Command('BeginAnswer', {
  input: { turn: TurnId, attempt: Attempt },
  events: [AnswerBegan],
  rejects: [TurnClosed],
}) {}
