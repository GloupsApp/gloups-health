import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { CoachPlate } from '../Ai/CoachVoice.ts';
import { Attempt } from '../Day/limits.ts';
import { Lever } from '../rules/lever.ts';
import { TurnId } from './Turn.id.ts';
import { TurnClosed } from './TurnClosed.rejection.ts';

/** The runs an allowance went to for nothing: what a turn gives back when it ends. */
export const Unspent = Schema.Array(Schema.String);

const Answer = {
  text: Schema.String,
  /** The week's lever, when this turn chose it. */
  lever: Schema.NullOr(Lever),
  /** The plate this turn portioned out. */
  plate: Schema.NullOr(CoachPlate),
};

export class TurnAnswered extends Domain.Event('TurnAnswered', { ...Answer, unspent: Unspent }) {}

/** Ends the turn with its whole answer: only the server sends it. */
export class FinishTurn extends Domain.Command('FinishTurn', {
  input: { turn: TurnId, attempt: Attempt, ...Answer },
  events: [TurnAnswered],
  rejects: [TurnClosed],
}) {}
