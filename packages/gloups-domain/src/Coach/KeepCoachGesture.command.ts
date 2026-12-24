import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { CoachMeal } from '../Ai/CoachActions.ts';
import { DayId } from '../Day/Day.id.ts';
import { Attempt, Id, Name, Spread } from '../Day/limits.ts';
import { MealLogged } from '../Day/LogMeal.command.ts';
import { Plate } from '../Day/Meal.ts';
import { MealNotFound } from '../Day/MealNotFound.rejection.ts';
import { MealCorrected } from '../Day/RecordEstimate.command.ts';
import { MealRemoved } from '../Day/RemoveMeal.command.ts';
import { Instant } from '../rules/calendar.ts';
import { Food, MealType } from '../rules/meal.ts';
import { TurnId } from './Turn.id.ts';
import { TurnClosed } from './TurnClosed.rejection.ts';

/** The coach did this to the journal. */
export class MealTouched extends Domain.Event('MealTouched', {
  /** The gesture, as the model's call names it: made once, however often it is asked for. */
  callId: Schema.String,
  meal: CoachMeal,
}) {}

const read = {
  title: Name,
  mealType: MealType,
  spread: Spread,
  items: Schema.Array(Food).check(Schema.isMinLength(1)),
};

/** The person changed the meal while the model was putting it right: the answer would undo that. */
export class MealChanged extends Domain.Rejection('MealChanged') {}

export const Gesture = Schema.Union([
  Schema.TaggedStruct('Log', {
    ...read,
    eatenAt: Instant,
    scale: Schema.NullOr(Schema.String),
    /** The model that read it. */
    model: Schema.String,
  }),
  Schema.TaggedStruct('Fix', {
    ...read,
    mealId: Id,
    /** What the person said of it, which the next estimates learn from. */
    words: Schema.String,
    /** The plate the model put right. */
    corrects: Plate,
  }),
  Schema.TaggedStruct('Remove', { mealId: Id }),
]);
export type Gesture = typeof Gesture.Type;

/**
 * Makes a gesture of the coach, on the day and on the turn together: a crash
 * between the two would have the next run make it again. Only the server sends it.
 */
export class KeepCoachGesture extends Domain.Command('KeepCoachGesture', {
  input: { turn: TurnId, attempt: Attempt, callId: Schema.String, day: DayId, gesture: Gesture },
  events: [MealTouched, MealLogged, MealCorrected, MealRemoved],
  rejects: [TurnClosed, MealNotFound, MealChanged],
}) {}
