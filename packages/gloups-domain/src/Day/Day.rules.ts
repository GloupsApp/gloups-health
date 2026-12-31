import * as Arr from 'effect/Array';

import { type DayState, holdsMeal } from './Day.state.ts';

/** Whether each of these is there once. */
const once = (names: readonly string[]) =>
  Arr.every(names, (name, at) => Arr.every(Arr.take(names, at), (before) => before !== name));

/*
 * What no day may be, whatever is sent to it. That a meal keeps a line is not
 * among them: its schema says it, and every command is proved to stay in it.
 */

export const AMealIsThereOnce = ({ meals }: DayState): boolean => once(Arr.map(meals, (meal) => meal.id));

export const AMomentHasOnePlan = ({ plans }: DayState): boolean => once(Arr.map(plans, (plan) => plan.mealType));

export const AReadingIsThereOnce = ({ reading }: DayState): boolean => once(Arr.map(reading, (one) => one.id));

/** A new meal is being read or is there, never both; foods and corrections are for a meal that is there. */
export const AMealIsReadOrThere = (day: DayState): boolean =>
  Arr.every(day.reading, ({ aim, mealId }) => holdsMeal({ day, mealId }) === (aim._tag !== 'NewMeal'));
