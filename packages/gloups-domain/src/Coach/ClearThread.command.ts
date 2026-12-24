import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { TurnId } from './Turn.id.ts';

/** These turns are to be forgotten, latest first. */
export class ThreadCleared extends Domain.Event('ThreadCleared', { turns: Schema.Array(TurnId) }) {}

/** Starts from a clean slate: every turn goes, the one being answered included. The week's lever stays. */
export class ClearThread extends Domain.Command('ClearThread', {
  middleware: [Session, Throttle],
  input: { person: PersonId },
  events: [ThreadCleared],
  rejects: [NotYours],
}) {}
