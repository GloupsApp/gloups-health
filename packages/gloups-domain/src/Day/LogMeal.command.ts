import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { NotYours } from '../NotYours.rejection.ts';
import { GivenInstant } from '../rules/calendar.ts';
import { MealSource, MealType } from '../rules/meal.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { DayId } from './Day.id.ts';
import { ReadingDismissed } from './DismissReading.command.ts';
import { Foods, Id, Name, PhotoKey, Spread } from './limits.ts';
import { DayMeal } from './Meal.ts';

/** A meal is on the day, whole: declared, read by the model, or come from another day. */
export class MealLogged extends Domain.Event('MealLogged', { meal: DayMeal }) {}

/**
 * Logs a meal whose figures are known: typed in, scanned, repeated, or picked
 * from the favourites. A meal already there is the outcome wanted.
 */
export class LogMeal extends Domain.Command(
  'LogMeal',
  {
    middleware: [Session, Throttle],
    input: {
      day: DayId,
      /** Made by the phone, so a meal logged offline has its name before the server hears of it. */
      mealId: Id,
      eatenAt: GivenInstant,
      mealType: MealType,
      source: MealSource,
      title: Name,
      /** 0 for declared values. A meal logged again keeps the one it had. */
      spread: Spread,
      /** Photos already sent for this very meal. */
      photos: Schema.Array(PhotoKey).check(Schema.isMaxLength(10)),
      items: Foods,
    },
    events: [MealLogged, ReadingDismissed],
    rejects: [NotYours],
  },
  { description: 'Log a meal the person ate, food by food, with its calories and macros.' },
) {}
