import * as Domain from '@alchemy.run/domain';

import { TurnFailed } from './FailTurn.command.ts';
import { TurnId } from './Turn.id.ts';

/** The deadline: whatever became of the run, the turn ends. It never refuses, because nobody waits for it. */
export class ExpireTurn extends Domain.Command('ExpireTurn', {
  input: { turn: TurnId },
  events: [TurnFailed],
}) {}
