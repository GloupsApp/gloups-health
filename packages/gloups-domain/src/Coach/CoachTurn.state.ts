import * as Arr from 'effect/Array';
import * as Schema from 'effect/Schema';

import { CoachMeal } from '../Ai/CoachActions.ts';
import { CoachPlate } from '../Ai/CoachVoice.ts';
import { DayId } from '../Day/Day.id.ts';
import type { AnswerBegan } from './BeginAnswer.command.ts';
import type { TurnAnswered } from './FinishTurn.command.ts';
import type { MealTouched } from './KeepCoachGesture.command.ts';
import type { PlateNoted } from './NotePlate.command.ts';
import type { CoachAnalysisReserved } from './ReserveCoachAnalysis.command.ts';
import type { TurnId } from './Turn.id.ts';
import type { AnswerWritten } from './WriteAnswer.command.ts';

const Open = Schema.TaggedStruct('Open', {
  /** The run that may write: 0 until the first begins. */
  attempt: Schema.Int,
  text: Schema.String,
  /** The gestures made, in order. */
  touched: Schema.Array(Schema.Struct({ callId: Schema.String, meal: CoachMeal })),
  /** The gestures not made yet that an analysis was set aside for, by the model's call. */
  reserved: Schema.Array(Schema.String),
});
export type OpenTurn = typeof Open.Type;

export const TurnState = Schema.Union([
  Schema.TaggedStruct('New', {}),
  Open,
  Schema.TaggedStruct('Closed', {
    plate: Schema.NullOr(CoachPlate),
    /** How many times the plate was noted. */
    noted: Schema.Int,
    /** The day it was last noted for. */
    day: Schema.NullOr(DayId),
  }),
]);
export type TurnState = typeof TurnState.Type;

export const newTurn: TurnState = { _tag: 'New' };

/** Whether this run may still write: the turn is open, and no later run took it. */
export function isWriting(input: { readonly turn: TurnState; readonly attempt: number }): boolean {
  return input.turn._tag === 'Open' && input.turn.attempt === input.attempt;
}

/** What an analysis for a gesture of the coach is set aside for. */
export function gestureRunOf(input: { readonly turn: TurnId; readonly callId: string }): string {
  return `${input.turn}/${input.callId}`;
}

/**
 * What a turn gives back when it ends: its question when nothing came of it,
 * and the analyses of the gestures it never made.
 */
export function unspentOf(input: {
  readonly turn: TurnId;
  readonly state: OpenTurn;
  readonly answered: boolean;
}): string[] {
  const { answered, state, turn } = input;
  return [...(answered ? [] : [turn]), ...Arr.map(state.reserved, (callId) => gestureRunOf({ turn, callId }))];
}

const closed = { _tag: 'Closed', plate: null, noted: 0, day: null } satisfies TurnState;

export const foldTurn = {
  CoachAsked: (): TurnState => ({ _tag: 'Open', attempt: 0, text: '', touched: [], reserved: [] }),
  AnswerBegan: (turn: TurnState, { attempt }: AnswerBegan): TurnState =>
    turn._tag === 'Open' ? { ...turn, attempt, text: '' } : turn,
  AnswerWritten: (turn: TurnState, { text }: AnswerWritten): TurnState =>
    turn._tag === 'Open' ? { ...turn, text: turn.text + text } : turn,
  AnswerRestarted: (turn: TurnState): TurnState => (turn._tag === 'Open' ? { ...turn, text: '' } : turn),
  ToolUsed: (turn: TurnState): TurnState => turn,
  CoachAnalysisReserved: (turn: TurnState, { callId }: CoachAnalysisReserved): TurnState =>
    turn._tag === 'Open' ? { ...turn, reserved: [...turn.reserved, callId] } : turn,
  MealTouched: (turn: TurnState, { callId, meal }: MealTouched): TurnState =>
    turn._tag === 'Open'
      ? {
          ...turn,
          touched: [...turn.touched, { callId, meal }],
          reserved: Arr.filter(turn.reserved, (one) => one !== callId),
        }
      : turn,
  TurnAnswered: (_: TurnState, { plate }: TurnAnswered): TurnState => ({ ...closed, plate }),
  TurnFailed: (): TurnState => closed,
  TurnCancelled: (): TurnState => closed,
  PlateNoted: (turn: TurnState, { day }: PlateNoted): TurnState =>
    turn._tag === 'Closed' ? { ...turn, noted: turn.noted + 1, day } : turn,
};
