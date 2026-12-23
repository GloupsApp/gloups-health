import * as Domain from '@alchemy.run/domain';

import { PersonId } from '../Person.id.ts';
import { TurnId } from './Turn.id.ts';

export class TurnEnded extends Domain.Event('TurnEnded', { turn: TurnId }) {}

/** The turn is over: the next question can come. Only the server sends it. */
export class EndTurn extends Domain.Command('EndTurn', {
  input: { person: PersonId, turn: TurnId },
  events: [TurnEnded],
}) {}
