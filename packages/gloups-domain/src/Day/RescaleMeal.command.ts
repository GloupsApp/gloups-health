import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { ScaleSize } from '../rules/meal.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { Id } from './limits.ts';
import { DayLine } from './Meal.ts';
import { MealNotFound } from './MealNotFound.rejection.ts';

/** The meal was not measured against anything, so there is no reference to argue with. */
export class NothingMeasured extends Domain.Rejection('NothingMeasured', {}, { httpApiStatus: 409 }) {}

export class MealRescaled extends Domain.Event('MealRescaled', {
  mealId: Schema.String,
  scaleFactor: Schema.Finite,
  items: Schema.Array(DayLine).check(Schema.isMinLength(1)),
}) {}

/**
 * Says the reference a photo was measured against was smaller or larger, which
 * moves the whole meal by the square of the error. Absolute: said again, it
 * changes nothing.
 */
export class RescaleMeal extends Domain.Command('RescaleMeal', {
  middleware: [Session, Throttle],
  input: { day: DayId, mealId: Id, size: ScaleSize },
  events: [MealRescaled],
  rejects: [NotYours, MealNotFound, NothingMeasured],
}) {}
