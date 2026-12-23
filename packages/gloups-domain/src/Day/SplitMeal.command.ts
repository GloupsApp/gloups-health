import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { Session } from '../Session.middleware.ts';
import { DayId } from './Day.id.ts';
import { ItemNotFound } from './ItemNotFound.rejection.ts';
import { Id } from './limits.ts';
import { DayMeal } from './Meal.ts';
import { MealNotFound } from './MealNotFound.rejection.ts';

/** Every food was named: there would be nothing left to split from. */
export class WholeMeal extends Domain.Rejection('WholeMeal', {}, { httpApiStatus: 409 }) {}

export class MealSplit extends Domain.Event('MealSplit', {
  mealId: Schema.String,
  /** The lines that were named: those it had left it. */
  itemIds: Schema.Array(Schema.String),
  /** The meal they make, under names of its own. */
  meal: DayMeal,
}) {}

/** Pulls foods out into a meal of their own: what was added was really another moment. */
export class SplitMeal extends Domain.Command('SplitMeal', {
  middleware: [Session],
  input: {
    day: DayId,
    mealId: Id,
    itemIds: Schema.Array(Schema.String),
    newMealId: Id,
  },
  events: [MealSplit],
  rejects: [NotYours, MealNotFound, ItemNotFound, WholeMeal],
}) {}
