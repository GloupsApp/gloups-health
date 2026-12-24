import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { Id, Servings } from './limits.ts';
import { DayLine } from './Meal.ts';
import { MealNotFound } from './MealNotFound.rejection.ts';

export class FoodsAdded extends Domain.Event('FoodsAdded', {
  mealId: Schema.String,
  /** The reading it answers, null when their values were known. */
  readingId: Schema.NullOr(Schema.String),
  items: Schema.Array(DayLine),
  /** The number of the line after them. */
  nextLine: Schema.Int,
}) {}

/** Adds foods whose values are known. A sentence goes through `AskEstimate`. */
export class AddFoods extends Domain.Command('AddFoods', {
  middleware: [Session, Throttle],
  input: { day: DayId, mealId: Id, items: Servings },
  events: [FoodsAdded],
  rejects: [NotYours, MealNotFound],
}) {}
