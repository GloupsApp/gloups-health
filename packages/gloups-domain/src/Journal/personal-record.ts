import * as Arr from 'effect/Array';
import { dual } from 'effect/Function';

import type { PersonalRecord } from '../Ai/MealReader.ts';
import type { PastItem } from '../rules/habits.ts';
import { type HabitsState, LATEST_FIXES, type PastDayMeal } from './Habits.state.ts';

function pastItem({ name, portion }: PastDayMeal['items'][number]): PastItem {
  const { carbG, fatG, fiberG, kcal, proteinG, quantity, unit } = portion;
  return { name, quantity, unit, kcal, proteinG, carbG, fatG, fiberG };
}

/** What the estimates and the coach read of a person's habits, on their clock. */
export const personalRecord: {
  (timeZone: string): (habits: HabitsState) => PersonalRecord;
  (habits: HabitsState, timeZone: string): PersonalRecord;
} = dual(
  2,
  ({ corrections, fixes, meals }: HabitsState, timeZone: string): PersonalRecord => ({
    timeZone,
    corrections: Arr.map(corrections, ({ text }) => text),
    meals: Arr.map(meals, ({ items, title }) => ({ title, items: Arr.map(items, pastItem) })),
    fixes: Arr.map(Arr.take(fixes, LATEST_FIXES), ({ name, realQuantity, saidQuantity, unit }) => ({
      name,
      unit,
      saidQuantity,
      realQuantity,
    })),
  }),
);
