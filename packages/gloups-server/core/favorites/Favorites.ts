import { Option } from 'effect';
import type {
  Favorite,
  FavoriteLine,
  FavoriteRevision,
  FavoriteSnapshot,
  FavoriteSourceMeal,
  FoodSuggestion,
  RetouchFavorite,
} from './Favorite';

const MAX_SUGGESTIONS = 24;

function totalKcal(items: readonly FavoriteLine[]): number {
  return Math.round(items.reduce((total, item) => total + item.kcal, 0));
}

export function snapshotFavorite(meal: FavoriteSourceMeal, itemId?: string): Option.Option<FavoriteSnapshot> {
  const selected = itemId === undefined ? meal.items : meal.items.filter((item) => item.id === itemId);
  const [first] = selected;
  if (first === undefined) return Option.none();

  const items = selected.map((item) => item.line);
  return Option.some({
    kind: itemId === undefined ? 'meal' : 'food',
    title: itemId === undefined ? meal.title : first.line.name,
    items,
    totalKcal: totalKcal(items),
    sourceMealId: meal.id,
    sourceItemId: itemId ?? null,
  });
}

export function reviseFavorite(existing: Favorite, patch: RetouchFavorite): FavoriteRevision {
  const items = patch.items ?? existing.items;
  return { title: patch.title ?? existing.title, items, totalKcal: totalKcal(items) };
}

export function suggestFoods(
  pinned: readonly Favorite[],
  recent: readonly FavoriteLine[],
  query?: string,
): FoodSuggestion[] {
  const needle = query?.toLowerCase() ?? '';
  const found = new Map<string, FoodSuggestion>();

  for (const favorite of pinned) {
    const [line] = favorite.items;
    if (line === undefined) continue;
    const key = line.name.toLowerCase();
    if (key.includes(needle)) found.set(key, { ...line, favoriteId: favorite.id });
  }

  for (const item of recent) {
    const key = item.name.toLowerCase();
    if (found.has(key)) continue;
    found.set(key, { ...item, favoriteId: null });
    if (found.size >= MAX_SUGGESTIONS) break;
  }

  return [...found.values()].slice(0, MAX_SUGGESTIONS);
}
