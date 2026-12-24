import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { LastItem } from './LastItem.rejection.ts';
import { Id } from './limits.ts';
import { Said } from './Meal.ts';
import { MealNotFound } from './MealNotFound.rejection.ts';

export class CookingConfirmed extends Domain.Event('CookingConfirmed', {
  mealId: Schema.String,
  fat: Schema.Boolean,
  /** The fats that were assumed and never there. */
  said: Schema.Array(Said),
}) {}

/**
 * Answers the one question a photo cannot: how it was cooked. The fat the
 * estimate assumed stops being a guess, or was never there and goes.
 */
export class ConfirmCooking extends Domain.Command('ConfirmCooking', {
  middleware: [Session, Throttle],
  input: { day: DayId, mealId: Id, fat: Schema.Boolean },
  events: [CookingConfirmed],
  rejects: [NotYours, MealNotFound, LastItem],
}) {}
