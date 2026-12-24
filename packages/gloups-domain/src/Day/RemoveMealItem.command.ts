import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { ItemNotFound } from './ItemNotFound.rejection.ts';
import { LastItem } from './LastItem.rejection.ts';
import { Id } from './limits.ts';
import { Said } from './Meal.ts';
import { MealNotFound } from './MealNotFound.rejection.ts';

export class MealItemRemoved extends Domain.Event('MealItemRemoved', {
  mealId: Schema.String,
  itemId: Schema.String,
  said: Said,
  choice: Schema.Boolean,
}) {}

/** Drops a food that was never on the plate. */
export class RemoveMealItem extends Domain.Command('RemoveMealItem', {
  middleware: [Session, Throttle],
  input: {
    day: DayId,
    mealId: Id,
    itemId: Schema.String,
    /** A tip was taken: nothing is learned from it. */
    choice: Schema.optionalKey(Schema.Boolean),
  },
  events: [MealItemRemoved],
  rejects: [NotYours, MealNotFound, ItemNotFound, LastItem],
}) {}
