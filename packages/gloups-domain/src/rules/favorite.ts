import * as Arr from 'effect/Array';
import { dual } from 'effect/Function';
import * as Num from 'effect/Number';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import { type Meal, Serving } from './meal.ts';

const SUGGESTIONS = 24;

/**
 * A meal or a food pinned by the person. A copy, not a reference, so it
 * outlives the meal it came from.
 */
export const Favorite = Schema.Struct({
  id: Schema.String,
  kind: Schema.Literals(['meal', 'food']),
  title: Schema.String,
  items: Schema.Array(Serving),
  /** Where it was pinned from, so a screen can show the star already filled. */
  sourceMealId: Schema.NullOr(Schema.String),
  sourceItemId: Schema.NullOr(Schema.String),
});
export type Favorite = typeof Favorite.Type;

/** What can be added to a meal in one tap. */
export interface FoodSuggestion extends Serving {
  /** Null when it was eaten lately rather than pinned. */
  readonly favoriteId: string | null;
}

export function favoriteKcal(items: readonly Serving[]): number {
  return Math.round(Num.sumAll(Arr.map(items, (item) => item.portion.kcal)));
}

function toServing({ name, hidden, portion }: Serving): Serving {
  return { name, hidden, portion };
}

/**
 * Pins a whole meal, or one of its foods. What is stored is a copy: the meal
 * can be edited or deleted afterwards without touching the favourite. Answers
 * null when the food is not on that meal.
 */
export const snapshot: {
  (itemId: string | null): (meal: Pick<Meal, 'id' | 'title' | 'items'>) => Omit<Favorite, 'id'> | null;
  (meal: Pick<Meal, 'id' | 'title' | 'items'>, itemId: string | null): Omit<Favorite, 'id'> | null;
} = dual(2, (meal: Pick<Meal, 'id' | 'title' | 'items'>, itemId: string | null): Omit<Favorite, 'id'> | null => {
  const items = Arr.map(itemId === null ? meal.items : Arr.filter(meal.items, (item) => item.id === itemId), toServing);
  const [first] = items;
  if (first === undefined) return null;

  return {
    kind: itemId === null ? 'meal' : 'food',
    title: itemId === null ? meal.title : first.name,
    items,
    sourceMealId: meal.id,
    sourceItemId: itemId,
  };
});

/**
 * What can be added to a meal without the model: the pinned foods first, then
 * what this person has eaten lately, one line per food.
 */
export function foodSuggestions(input: {
  /** Every favourite: only the foods are offered here, never a whole meal. */
  readonly pinned: readonly Favorite[];
  /** The foods of their latest meals, newest first. */
  readonly recent: readonly Serving[];
  /** What was typed, empty for everything. */
  readonly query: string;
}): FoodSuggestion[] {
  const needle = Str.toLowerCase(input.query);
  const matches = (name: string) => Str.includes(Str.toLowerCase(name), needle);
  const found = new Map<string, FoodSuggestion>();

  for (const favorite of input.pinned) {
    const [line] = favorite.items;
    if (favorite.kind !== 'food' || line === undefined || !matches(line.name)) continue;
    found.set(Str.toLowerCase(line.name), { ...toServing(line), favoriteId: favorite.id });
  }

  for (const item of input.recent) {
    if (found.size >= SUGGESTIONS) break;
    const key = Str.toLowerCase(item.name);
    if (found.has(key) || !matches(item.name)) continue;
    found.set(key, { ...toServing(item), favoriteId: null });
  }

  return [...found.values()].slice(0, SUGGESTIONS);
}
