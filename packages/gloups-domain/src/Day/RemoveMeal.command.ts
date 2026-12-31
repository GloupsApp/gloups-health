import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { Id } from './limits.ts';

/** The meal is gone for good, with whatever was still being read for it. */
export class MealRemoved extends Domain.Event('MealRemoved', {
  mealId: Schema.String,
  /** The photos nothing shows any more. */
  photos: Schema.Array(Schema.String),
  /** The readings it stopped before any food came: what they set aside is given back. */
  unread: Schema.Array(Schema.String),
}) {}

/** Takes a meal out of the day, or stops one still being read. One already gone is the outcome wanted. */
export class RemoveMeal extends Domain.Command('RemoveMeal', {
  middleware: [Session, Throttle],
  input: { day: DayId, mealId: Id },
  events: [MealRemoved],
  rejects: [NotYours],
}) {}
