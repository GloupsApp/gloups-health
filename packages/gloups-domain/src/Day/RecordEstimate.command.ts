import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { Instant } from '../rules/calendar.ts';
import { Food, MealType } from '../rules/meal.ts';
import { FoodsAdded } from './AddFoods.command.ts';
import { DayId } from './Day.id.ts';
import { EstimateFailed } from './FailEstimate.command.ts';
import { Attempt, Id, Name, Spread } from './limits.ts';
import { MealLogged } from './LogMeal.command.ts';
import { DayLine, Plate } from './Meal.ts';

/** The model wrote the meal anew from what the person said of it. */
export class MealCorrected extends Domain.Event('MealCorrected', {
  mealId: Schema.String,
  /** The reading it answers, null when the coach did it. */
  readingId: Schema.NullOr(Schema.String),
  /** What they said, which the next estimates learn from. */
  words: Schema.String,
  title: Schema.String,
  mealType: MealType,
  spread: Schema.Finite,
  items: Schema.Array(DayLine).check(Schema.isMinLength(1)),
  /** The number of the line after them: the lines it replaces keep their names to themselves. */
  nextLine: Schema.Int,
}) {}

/**
 * The model's answer. What it becomes is what was asked for: a meal, foods on
 * one, or a meal corrected, unless that one was changed meanwhile. Only the server sends it, and a reading since
 * removed, failed or begun again ignores it.
 */
export class RecordEstimate extends Domain.Command('RecordEstimate', {
  input: {
    day: DayId,
    readingId: Id,
    attempt: Attempt,
    title: Name,
    mealType: MealType,
    /** Where a new meal belongs in the day, worked out with `placeInSlot`. */
    eatenAt: Instant,
    spread: Spread,
    /** What a photo was measured against, null when nothing was. */
    scale: Schema.NullOr(Schema.String),
    /** The model that answered. */
    model: Schema.String,
    items: Schema.Array(Food).check(Schema.isMinLength(1)),
    /** The plate the model put right, null when it was asked for something else. */
    corrects: Schema.NullOr(Plate),
  },
  events: [MealLogged, FoodsAdded, MealCorrected, EstimateFailed],
}) {}
