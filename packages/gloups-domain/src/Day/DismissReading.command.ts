import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { Id } from './limits.ts';
import { MealRemoved } from './RemoveMeal.command.ts';

export class ReadingDismissed extends Domain.Event('ReadingDismissed', {
  readingId: Schema.String,
  /** Whether it was stopped before any food came: what it set aside is then given back. */
  unread: Schema.Boolean,
}) {}

/**
 * Takes a reading off the day, failed or not, and leaves the meal it was for as
 * it is. For a meal not read yet it is the same as removing that meal.
 */
export class DismissReading extends Domain.Command('DismissReading', {
  middleware: [Session, Throttle],
  input: { day: DayId, readingId: Id },
  events: [ReadingDismissed, MealRemoved],
  rejects: [NotYours],
}) {}
