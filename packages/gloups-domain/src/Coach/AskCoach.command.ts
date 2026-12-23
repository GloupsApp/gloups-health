import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { QuestionReserved } from '../Account/QuestionReserved.event.ts';
import { QuotaExhausted } from '../Account/QuotaExhausted.rejection.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { Language } from '../rules/language.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { TurnId } from './Turn.id.ts';
import { TurnOpen } from './TurnOpen.rejection.ts';

/** A question for the coach. It keeps what was asked, never the prompt: the rest is looked up when it answers. */
export class CoachAsked extends Domain.Event('CoachAsked', { message: Schema.String, language: Language }) {}

/** The thread has one more turn, and no other can begin until it is over. */
export class TurnOpened extends Domain.Event('TurnOpened', { turn: TurnId }) {}

/**
 * Asks the coach, and sets a question of the week aside for it. The answer is
 * written to `CoachTurnSheet`, whether anyone watches or not.
 */
export class AskCoach extends Domain.Command('AskCoach', {
  middleware: [Session, Throttle],
  input: {
    turn: TurnId,
    message: Schema.String.check(Schema.isMinLength(2), Schema.isMaxLength(500)),
    /** What the person reads, so the answer is written in it. */
    language: Language,
  },
  events: [CoachAsked, TurnOpened, QuestionReserved],
  rejects: [NotYours, QuotaExhausted, TurnOpen],
}) {}
