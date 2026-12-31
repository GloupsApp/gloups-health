import * as Domain from '@alchemy.run/domain';
import * as DateTime from 'effect/DateTime';
import * as Schema from 'effect/Schema';

import { CoachTurn } from '../Coach/CoachTurn.aggregate.ts';
import { isTurnId } from '../Coach/Turn.id.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { ownedView } from '../owned.ts';
import { Instant } from '../rules/calendar.ts';
import { Session } from '../Session.middleware.ts';

const Said = Schema.Struct({ content: Schema.String, at: Instant });
type Said = typeof Said.Type;

const Exchange = Schema.Struct({ question: Schema.NullOr(Said), answer: Schema.NullOr(Said) });
export type Exchange = typeof Exchange.Type;

const said = (content: string, { at }: { readonly at: DateTime.Utc }): Said => ({
  content,
  at: DateTime.toEpochMillis(at),
});

/**
 * What was asked and answered in one turn, and when: for an export, since
 * `Conversation` holds the latest turns only and `CoachTurnSheet` tells no time.
 */
export class CoachExchange extends Domain.View('CoachExchange', {
  from: [CoachTurn],
  key: CoachTurn,
  middleware: [Session],
  rejects: [NotYours],
  state: Exchange,
  initial: { question: null, answer: null },
  evolve: {
    CoachAsked: (turn, { message }, recorded) => ({ ...turn, question: said(message, recorded) }),
    TurnAnswered: (turn, { text }, recorded) => ({ ...turn, answer: said(text, recorded) }),
    // What was written of it before it was stopped.
    TurnCancelled: (turn, { text }, recorded) => ({ ...turn, answer: text === '' ? null : said(text, recorded) }),
  },
  // Nothing listens to it.
  events: [],
}) {}

export const CoachExchangeLive = CoachExchange.toLayer(ownedView(isTurnId));
