import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { ItemNotFound } from './ItemNotFound.rejection.ts';
import { Id, Name } from './limits.ts';
import { DayLine, Said } from './Meal.ts';
import { MealNotFound } from './MealNotFound.rejection.ts';

/** The food was never offered as what this one could be. */
export class AlternativeNotFound extends Domain.Rejection('AlternativeNotFound', {}, { httpApiStatus: 404 }) {}

export class MealItemSwapped extends Domain.Event('MealItemSwapped', {
  mealId: Schema.String,
  itemId: Schema.String,
  /** The whole line, as it is now. */
  item: DayLine,
  said: Said,
  choice: Schema.Boolean,
}) {}

/**
 * Takes one of the foods the model said this one could be. It carries its own
 * values, and the food it replaces becomes the way back.
 */
export class SwapMealItem extends Domain.Command('SwapMealItem', {
  middleware: [Session, Throttle],
  input: {
    day: DayId,
    mealId: Id,
    itemId: Schema.String,
    name: Name,
    /** A tip was taken: nothing is learned from it. */
    choice: Schema.optionalKey(Schema.Boolean),
  },
  events: [MealItemSwapped],
  rejects: [NotYours, MealNotFound, ItemNotFound, AlternativeNotFound],
}) {}
