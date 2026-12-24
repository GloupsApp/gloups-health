import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { ItemNotFound } from './ItemNotFound.rejection.ts';
import { Id } from './limits.ts';
import { MealNotFound } from './MealNotFound.rejection.ts';

export class MealItemConfirmed extends Domain.Event('MealItemConfirmed', {
  mealId: Schema.String,
  itemId: Schema.String,
}) {}

/** Says a food the model was unsure of was right. It already counted: only the doubt goes. */
export class ConfirmMealItem extends Domain.Command('ConfirmMealItem', {
  middleware: [Session, Throttle],
  input: { day: DayId, mealId: Id, itemId: Schema.String },
  events: [MealItemConfirmed],
  rejects: [NotYours, MealNotFound, ItemNotFound],
}) {}
