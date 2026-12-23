import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { CoachMeal } from '../Ai/CoachActions.ts';
import { CoachPlate, CoachTool } from '../Ai/CoachVoice.ts';
import { AiCode } from '../Ai/Failure.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { ownedView } from '../owned.ts';
import { Lever } from '../rules/lever.ts';
import { Session } from '../Session.middleware.ts';
import { CoachTurn } from './CoachTurn.aggregate.ts';
import { isTurnId } from './Turn.id.ts';

/** One turn as it goes: what a screen follows while the coach answers. */
export class CoachTurnSheet extends Domain.View('CoachTurnSheet', {
  from: [CoachTurn],
  key: CoachTurn,
  middleware: [Session],
  rejects: [NotYours],
  state: Schema.Struct({
    question: Schema.String,
    status: Schema.Literals(['thinking', 'writing', 'answered', 'failed', 'cancelled']),
    /** The answer so far. */
    text: Schema.String,
    /** What the coach is at, null once it writes or is done. */
    tool: Schema.NullOr(CoachTool),
    meals: Schema.Array(CoachMeal),
    /** The week's lever, when this turn chose it. */
    lever: Schema.NullOr(Lever),
    plate: Schema.NullOr(CoachPlate),
    /** Why no answer came. */
    code: Schema.NullOr(AiCode),
  }),
  initial: { question: '', status: 'thinking', text: '', tool: null, meals: [], lever: null, plate: null, code: null },
  evolve: {
    CoachAsked: (sheet, { message }) => ({ ...sheet, question: message }),
    AnswerBegan: (sheet) => ({ ...sheet, status: 'thinking' as const, text: '', tool: null }),
    AnswerWritten: (sheet, { text }) => ({ ...sheet, status: 'writing' as const, text: sheet.text + text, tool: null }),
    AnswerRestarted: (sheet) => ({ ...sheet, status: 'thinking' as const, text: '' }),
    ToolUsed: (sheet, { tool }) => ({ ...sheet, tool }),
    MealTouched: (sheet, { meal }) => ({ ...sheet, meals: [...sheet.meals, meal] }),
    TurnAnswered: (sheet, { lever, plate, text }) => ({
      ...sheet,
      status: 'answered' as const,
      text,
      tool: null,
      lever,
      plate,
    }),
    TurnFailed: (sheet, { code }) => ({ ...sheet, status: 'failed' as const, tool: null, code }),
    TurnCancelled: (sheet) => ({ ...sheet, status: 'cancelled' as const, tool: null }),
  },
  // Nothing listens to it.
  events: [],
}) {}

export const CoachTurnSheetLive = CoachTurnSheet.toLayer(ownedView(isTurnId));
