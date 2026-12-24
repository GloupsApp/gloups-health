import type { PersonId } from '@gloups/domain/Person.id';
import type { DaySummary as Summary } from '@gloups/domain/rules/day';
import type { MealView } from '@gloups/domain/rules/meal';
import { Array as Arr, DateTime, String as Str } from 'effect';
import { personPrefix } from '../Photos/photo-key.ts';
import type { AgentDay, AgentMeal } from './Shapes.ts';

/*
 * What the tools answer, in the words agents have had from the start. Some of
 * them name what the journal no longer keeps, and are given what it knows.
 */

/** The least of a food an answer shows: agents were promised more than none, and a small share of little rounds to it. */
const LEAST = 0.1;

/** A meal as agents read it. */
export function mealAnswer({ meal, person }: { readonly meal: MealView; readonly person: PersonId }): AgentMeal {
  const eatenAt = DateTime.formatIso(DateTime.makeUnsafe(meal.eatenAt));
  return {
    ...meal,
    eatenAt,
    // A plate still being read is no meal yet: the day counts those apart.
    status: 'analyzed',
    // Where a photo is kept starts with whose it is, which an agent has no use for.
    photos: Arr.map(meal.photos, (key) => ({ id: Str.replace(personPrefix(person), '')(key), takenAt: eatenAt })),
    items: Arr.map(meal.items, (item) => ({
      ...item,
      quantity: item.quantity > 0 ? item.quantity : LEAST,
      photoId: null,
    })),
  };
}

/** A day as agents read it. */
export function dayAnswer(input: {
  readonly date: string;
  readonly person: PersonId;
  readonly summary: Summary;
}): AgentDay {
  const { date, person, summary } = input;
  return {
    ...summary,
    planned: Arr.map(summary.planned, (plan) => ({
      ...plan,
      // A day holds one plan a moment at most, so the moment names it.
      id: `${date}.${plan.mealType}`,
      date,
    })),
    meals: Arr.map(summary.meals, (meal) => mealAnswer({ meal, person })),
  };
}
