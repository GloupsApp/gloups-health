import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { Attempt } from '../Day/limits.ts';
import { TurnId } from './Turn.id.ts';
import { TurnClosed } from './TurnClosed.rejection.ts';

/** The words since the last ones. */
export class AnswerWritten extends Domain.Event('AnswerWritten', { text: Schema.String }) {}

/** Adds to the answer: only the server sends it. */
export class WriteAnswer extends Domain.Command('WriteAnswer', {
  input: { turn: TurnId, attempt: Attempt, text: Schema.String },
  events: [AnswerWritten],
  rejects: [TurnClosed],
}) {}
