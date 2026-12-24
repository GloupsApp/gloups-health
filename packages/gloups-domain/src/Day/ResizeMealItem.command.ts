import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { ItemNotFound } from './ItemNotFound.rejection.ts';
import { Id, Quantity, Unit } from './limits.ts';
import { DayLine, Said } from './Meal.ts';
import { MealNotFound } from './MealNotFound.rejection.ts';

export class MealItemResized extends Domain.Event('MealItemResized', {
  mealId: Schema.String,
  itemId: Schema.String,
  /** The whole line, as it is now. */
  item: DayLine,
  said: Said,
  choice: Schema.Boolean,
}) {}

/** Says how much of a food was eaten. A rule of three, never a question to the model. */
export class ResizeMealItem extends Domain.Command('ResizeMealItem', {
  middleware: [Session, Throttle],
  input: {
    day: DayId,
    mealId: Id,
    itemId: Schema.String,
    quantity: Quantity,
    /** Another unit says the same portion in other words. */
    unit: Schema.optionalKey(Unit),
    /** A tip was taken: the plate changed, so the estimate was not wrong and nothing is learned. */
    choice: Schema.optionalKey(Schema.Boolean),
  },
  events: [MealItemResized],
  rejects: [NotYours, MealNotFound, ItemNotFound],
}) {}
