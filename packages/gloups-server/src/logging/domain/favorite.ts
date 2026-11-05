import type { Favorite, FavoriteLine, FoodSuggestion } from '@gloups/contracts';
import { Schema } from 'effect';

export const FavoriteId = Schema.String.pipe(Schema.brand('FavoriteId'));
export type FavoriteId = typeof FavoriteId.Type;

/** Enough recent lines to cover what someone eats in a fortnight. */
export const RECENT_ITEMS = 300;
const SUGGESTIONS = 24;

/** A line of a logged meal, with the id a single food is pinned by. */
export type MealLine = FavoriteLine & { readonly id: string };

export interface PinnableMeal {
  readonly id: string;
  readonly title: string;
  readonly items: readonly MealLine[];
}

export interface NewFavorite {
  readonly kind: 'MEAL' | 'FOOD';
  readonly title: string;
  readonly items: FavoriteLine[];
  readonly totalKcal: number;
  readonly sourceMealId: string;
  readonly sourceItemId: string | null;
}

export function totalKcal(items: readonly FavoriteLine[]): number {
  return Math.round(items.reduce((total, item) => total + item.kcal, 0));
}

function toLine(item: FavoriteLine): FavoriteLine {
  return {
    name: item.name,
    quantity: item.quantity,
    unit: item.unit,
    grams: item.grams,
    hidden: item.hidden,
    kcal: item.kcal,
    proteinG: item.proteinG,
    carbG: item.carbG,
    fatG: item.fatG,
    fiberG: item.fiberG,
    alcoholG: item.alcoholG,
  };
}

/**
 * Pins a whole meal, or one of its foods. What is stored is a copy: the meal
 * can be edited or deleted afterwards without touching the favourite. Answers
 * null when the food is not on that meal.
 */
export function snapshot(meal: PinnableMeal, itemId: string | undefined): NewFavorite | null {
  const lines = itemId === undefined ? meal.items : meal.items.filter((item) => item.id === itemId);
  if (lines.length === 0) return null;

  const items = lines.map(toLine);
  return {
    kind: itemId === undefined ? 'MEAL' : 'FOOD',
    title: itemId === undefined ? meal.title : items[0].name,
    items,
    totalKcal: totalKcal(items),
    sourceMealId: meal.id,
    sourceItemId: itemId ?? null,
  };
}

/**
 * What can be added to a meal without the model: the pinned foods first, then
 * what this person has eaten lately, one line per food.
 */
export function foodSuggestions(
  pinned: readonly Favorite[],
  recent: readonly FavoriteLine[],
  query: string | undefined,
): FoodSuggestion[] {
  const needle = query?.toLowerCase() ?? '';
  const found = new Map<string, FoodSuggestion>();

  for (const favorite of pinned) {
    const line = favorite.items[0];
    if (line === undefined) continue;
    if (!line.name.toLowerCase().includes(needle)) continue;
    found.set(line.name.toLowerCase(), { ...line, favoriteId: favorite.id });
  }

  for (const item of recent) {
    const key = item.name.toLowerCase();
    if (found.has(key)) continue;
    found.set(key, { ...toLine(item), favoriteId: null });
    if (found.size >= SUGGESTIONS) break;
  }

  return [...found.values()].slice(0, SUGGESTIONS);
}
