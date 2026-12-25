import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { GivenInstant } from '../rules/calendar.ts';
import { MealType } from '../rules/meal.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { ReadingDismissed } from './DismissReading.command.ts';
import { Id } from './limits.ts';
import { MealLogged } from './LogMeal.command.ts';
import { MealNotFound } from './MealNotFound.rejection.ts';

/** The meal left for another day, photos included: `MealLogged` says it arrived there. */
export class MealMovedAway extends Domain.Event('MealMovedAway', {
  mealId: Schema.String,
  to: DayId,
  /** The readings it stopped before any food came: what they set aside is given back. */
  unread: Schema.Array(Schema.String),
}) {}

/** Puts a meal on another day: it leaves one and joins the other, or neither. */
export class MoveMeal extends Domain.Command('MoveMeal', {
  middleware: [Session, Throttle],
  input: { from: DayId, to: DayId, mealId: Id, eatenAt: GivenInstant, mealType: MealType },
  events: [MealMovedAway, MealLogged, ReadingDismissed],
  rejects: [NotYours, MealNotFound],
}) {}
