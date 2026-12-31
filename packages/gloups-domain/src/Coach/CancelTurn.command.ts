import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { Unspent } from './FinishTurn.command.ts';
import { TurnId } from './Turn.id.ts';

/** The person stopped it there, with this much written. */
export class TurnCancelled extends Domain.Event('TurnCancelled', { text: Schema.String, unspent: Unspent }) {}

/** Stops the answer being written. One already over is the outcome wanted. */
export class CancelTurn extends Domain.Command('CancelTurn', {
  middleware: [Session, Throttle],
  input: { turn: TurnId },
  events: [TurnCancelled],
  rejects: [NotYours],
}) {}
