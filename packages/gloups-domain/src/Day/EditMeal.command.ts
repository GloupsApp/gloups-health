import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { GivenInstant, Instant } from '../rules/calendar.ts';
import { MealType } from '../rules/meal.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { Id, Name } from './limits.ts';
import { MealNotFound } from './MealNotFound.rejection.ts';

export class MealEdited extends Domain.Event('MealEdited', {
  mealId: Schema.String,
  title: Schema.String,
  mealType: MealType,
  eatenAt: Instant,
}) {}

/**
 * Renames a meal, or says when it was eaten, within its day: `MoveMeal` takes
 * it to another. The hour does not follow the moment by itself: whoever changes
 * the moment works it out with `placeInSlot` and sends both.
 */
export class EditMeal extends Domain.Command('EditMeal', {
  middleware: [Session, Throttle],
  input: {
    day: DayId,
    mealId: Id,
    title: Schema.optionalKey(Name),
    mealType: Schema.optionalKey(MealType),
    eatenAt: Schema.optionalKey(GivenInstant),
  },
  events: [MealEdited],
  rejects: [NotYours, MealNotFound],
}) {}
