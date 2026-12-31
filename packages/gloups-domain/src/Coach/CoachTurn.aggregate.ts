import * as Domain from '@alchemy.run/domain';
import * as Effect from 'effect/Effect';

import { mustOwn } from '../owned.ts';
import { CoachAsked } from './AskCoach.command.ts';
import { AnswerBegan, BeginAnswer } from './BeginAnswer.command.ts';
import { CancelTurn, TurnCancelled } from './CancelTurn.command.ts';
import { foldTurn, isWriting, newTurn, TurnState, unspentOf } from './CoachTurn.state.ts';
import { ExpireTurn } from './ExpireTurn.command.ts';
import { FailTurn, TurnFailed } from './FailTurn.command.ts';
import { FinishTurn, TurnAnswered } from './FinishTurn.command.ts';
import { MealTouched } from './KeepCoachGesture.command.ts';
import { PlateNoted } from './NotePlate.command.ts';
import { CoachAnalysisReserved } from './ReserveCoachAnalysis.command.ts';
import { AnswerRestarted, RestartAnswer } from './RestartAnswer.command.ts';
import { isTurnId, TurnId } from './Turn.id.ts';
import { TurnClosed } from './TurnClosed.rejection.ts';
import { ToolUsed, UseTool } from './UseTool.command.ts';
import { AnswerWritten, WriteAnswer } from './WriteAnswer.command.ts';

/**
 * One question to the coach, and the answer as it is written.
 *
 * Every write names its run, and one from a run that lost the turn is refused:
 * two of them never mix, and nothing is written once the turn is over.
 */
export class CoachTurn extends Domain.Aggregate('CoachTurn', {
  id: TurnId,
  state: TurnState,
  initial: newTurn,
  commands: [BeginAnswer, WriteAnswer, RestartAnswer, UseTool, FinishTurn, FailTurn, ExpireTurn, CancelTurn],
  events: [CoachAsked, CoachAnalysisReserved, MealTouched, PlateNoted],
  keyOf: (command) => command.turn,
  transitions: {
    ATurnThatIsOverStaysOver: ({ after, before }) => before._tag !== 'Closed' || after._tag === 'Closed',
  },
  decide: {
    BeginAnswer: (turn, { attempt }) =>
      turn._tag === 'Open' && attempt === turn.attempt + 1 ? [AnswerBegan.make({ attempt })] : TurnClosed.make(),
    WriteAnswer: (turn, { attempt, text }) =>
      isWriting({ turn, attempt }) ? [AnswerWritten.make({ text })] : TurnClosed.make(),
    RestartAnswer: (turn, { attempt }) =>
      isWriting({ turn, attempt }) ? [AnswerRestarted.make()] : TurnClosed.make(),
    UseTool: (turn, { attempt, tool }) =>
      isWriting({ turn, attempt }) ? [ToolUsed.make({ tool })] : TurnClosed.make(),
    FinishTurn: (state, { attempt, lever, plate, text, turn }) =>
      state._tag === 'Open' && state.attempt === attempt
        ? [TurnAnswered.make({ text, lever, plate, unspent: unspentOf({ turn, state, answered: true }) })]
        : TurnClosed.make(),
    FailTurn: (state, { attempt, code, turn }) =>
      state._tag === 'Open' && state.attempt === attempt
        ? [TurnFailed.make({ code, unspent: unspentOf({ turn, state, answered: false }) })]
        : TurnClosed.make(),
    ExpireTurn: (state, { turn }) =>
      state._tag === 'Open'
        ? [TurnFailed.make({ code: 'ai_overloaded', unspent: unspentOf({ turn, state, answered: false }) })]
        : [],
    CancelTurn: Effect.fn(function* (state, { turn }) {
      yield* mustOwn(turn, isTurnId);
      if (state._tag !== 'Open') return [];
      // Someone who read words of it has had an answer: stopped just before its end, it would never cost one.
      const unspent = unspentOf({ turn, state, answered: state.text !== '' });
      return [TurnCancelled.make({ text: state.text, unspent })];
    }),
  },
  evolve: foldTurn,
}) {}
