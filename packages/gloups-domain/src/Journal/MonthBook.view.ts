import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';

import { ReviewedDay } from '../Body/ReviewBudget.command.ts';
import { dateOf } from '../Day/Day.id.ts';
import type { DayState } from '../Day/Day.state.ts';
import { DaySheet } from '../Day/DaySheet.view.ts';
import { MealLogged } from '../Day/LogMeal.command.ts';
import type { DayMeal } from '../Day/Meal.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { ownedView } from '../owned.ts';
import { COUNTED_CONFIDENCE, MealSource, totalsOf } from '../rules/meal.ts';
import { Session } from '../Session.middleware.ts';
import { isMonthId, MonthId, monthOfDay } from './Month.id.ts';

/** A meal in one line, as a list shows it: its figures, and its foods by name only. */
export const BookMeal = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  source: MealSource,
  /** The key of every photo of it, oldest first. */
  photos: Schema.Array(Schema.String),
  /** The names of its foods, which a search looks through too. */
  foods: Schema.Array(Schema.String),
  /** Whether it holds a food the model was not sure of, and nobody has settled. */
  unsure: Schema.Boolean,
  ...ReviewedDay.fields.meals.value.fields,
});
export type BookMeal = typeof BookMeal.Type;

/** A day of the book: the `JournalDay` the rules read, its latest meal first. */
export const BookDay = Schema.Struct({ ...ReviewedDay.fields, meals: Schema.Array(BookMeal) });
export type BookDay = typeof BookDay.Type;

function lineOf(meal: DayMeal): BookMeal {
  const { carbG, fatG, fiberG, proteinG, totalKcal } = totalsOf(meal);
  return {
    id: meal.id,
    title: meal.title,
    source: meal.source,
    photos: meal.photos,
    foods: Arr.map(meal.items, (line) => line.name),
    unsure: Arr.some(meal.items, (line) => line.confidence < COUNTED_CONFIDENCE),
    eatenAt: meal.eatenAt,
    mealType: meal.mealType,
    totalKcal,
    proteinG,
    carbG,
    fatG,
    fiberG,
  };
}

const latestMeal = Order.mapInput(Order.flip(Order.Number), (meal: BookMeal) => meal.eatenAt);
const latestDay = Order.mapInput(Order.flip(Order.String), (day: BookDay) => day.date);

function pageOf(date: string, { fasted, hunger, meals }: DayState): BookDay {
  return { date, meals: Arr.sort(Arr.map(meals, lineOf), latestMeal), hunger, fasted };
}

/**
 * A month of days, latest first: what history, progress, the fortnight review
 * and the export read. A day stays in it once emptied, because its events are
 * still kept, and an erasure finds them here.
 */
export class MonthBook extends Domain.View('MonthBook', {
  from: [DaySheet],
  key: MonthId,
  keyOf: {
    DaySheet: ({ source }) => monthOfDay(source.id),
    // It changes no line here, and a view keeps every input it is given.
    FoodSpotted: () => undefined,
  },
  middleware: [Session],
  rejects: [NotYours],
  state: Schema.Struct({ days: Schema.Array(BookDay) }),
  initial: { days: [] },
  evolve: {
    DaySheet: ({ days }, _, { source, state }) => {
      const date = dateOf(source.id);
      const others = Arr.filter(days, (day) => day.date !== date);
      return { days: state === null ? others : Arr.sort([...others, pageOf(date, state)], latestDay) };
    },
  },
  // `ReviewingBudget` listens to this one. Each event passed on is kept with the whole month.
  events: [MealLogged],
}) {}

export const MonthBookLive = MonthBook.toLayer(ownedView(isMonthId));
