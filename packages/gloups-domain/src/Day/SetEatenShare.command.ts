import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { EatenShare } from '../rules/meal.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { Id } from './limits.ts';
import { DayLine } from './Meal.ts';
import { MealNotFound } from './MealNotFound.rejection.ts';

export class EatenShareSet extends Domain.Event('EatenShareSet', {
  mealId: Schema.String,
  eatenShare: Schema.Finite,
  items: Schema.Array(DayLine).check(Schema.isMinLength(1)),
}) {}

/** Says how much of the plate was left. Absolute: half left is half of what was served, however often it is said. */
export class SetEatenShare extends Domain.Command('SetEatenShare', {
  middleware: [Session, Throttle],
  input: { day: DayId, mealId: Id, share: EatenShare },
  events: [EatenShareSet],
  rejects: [NotYours, MealNotFound],
}) {}
