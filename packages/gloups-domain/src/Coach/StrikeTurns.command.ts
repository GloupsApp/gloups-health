import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { PersonId } from '../Person.id.ts';
import { TurnId } from './Turn.id.ts';

export class TurnsStruck extends Domain.Event('TurnsStruck', { turns: Schema.Array(TurnId) }) {}

/** These cleared turns are deleted: the thread need not name them any more. Only the server sends it. */
export class StrikeTurns extends Domain.Command('StrikeTurns', {
  input: { person: PersonId, turns: Schema.Array(TurnId) },
  events: [TurnsStruck],
}) {}
