import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { MealType } from '../rules/meal.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';

export class FastNoted extends Domain.Event('FastNoted', { mealType: MealType, fasted: Schema.Boolean }) {}

/** Says a meal was skipped that day, or was not after all. */
export class NoteFast extends Domain.Command('NoteFast', {
  middleware: [Session, Throttle],
  input: {
    day: DayId,
    /** Nobody goes without a snack: it is a gap only for a meal. */
    mealType: Schema.Literals(['breakfast', 'lunch', 'dinner']),
    fasted: Schema.Boolean,
  },
  events: [FastNoted],
  rejects: [NotYours],
}) {}
