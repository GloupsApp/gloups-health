import { Data, Effect } from 'effect';
import type { FavoriteLine, FoodSuggestion, PinFavorite, RetouchFavorite } from './Favorite';
import type { FavoritesRepository } from './FavoritesRepository';

const RECENT_ITEMS = 300;
const SUGGESTIONS = 24;

export class FavoriteNotFound extends Data.TaggedError('FavoriteNotFound')<{
  readonly code: 'meal_not_found' | 'item_not_found' | 'favorite_not_found';
}> {}

function totalKcal(items: readonly FavoriteLine[]): number {
  return Math.round(items.reduce((total, item) => total + item.kcal, 0));
}

export function makeFavorites(repository: FavoritesRepository) {
  const pin = Effect.fn('Favorites.pin')(function* (userId: string, input: PinFavorite) {
    const meal = yield* repository.findSourceMeal(userId, input.mealId);
    if (meal === undefined) return yield* new FavoriteNotFound({ code: 'meal_not_found' });

    const selected = input.itemId === undefined ? meal.items : meal.items.filter((item) => item.id === input.itemId);
    const [first] = selected;
    if (first === undefined) return yield* new FavoriteNotFound({ code: 'item_not_found' });

    const items = selected.map((item) => item.line);
    return yield* repository.create(userId, {
      kind: input.itemId === undefined ? 'meal' : 'food',
      title: input.itemId === undefined ? meal.title : first.line.name,
      items,
      totalKcal: totalKcal(items),
      sourceMealId: meal.id,
      sourceItemId: input.itemId ?? null,
    });
  });

  const retouch = Effect.fn('Favorites.retouch')(function* (userId: string, id: string, patch: RetouchFavorite) {
    const updated = yield* repository.revise(userId, id, (existing) => {
      const items = patch.items ?? existing.items;
      return { title: patch.title ?? existing.title, items, totalKcal: totalKcal(items) };
    });
    if (updated === undefined) return yield* new FavoriteNotFound({ code: 'favorite_not_found' });
    return updated;
  });

  const unpin = Effect.fn('Favorites.unpin')(function* (userId: string, id: string) {
    if (!(yield* repository.remove(userId, id))) {
      return yield* new FavoriteNotFound({ code: 'favorite_not_found' });
    }
  });

  const used = Effect.fn('Favorites.used')(function* (userId: string, id: string) {
    if (!(yield* repository.recordUse(userId, id))) {
      return yield* new FavoriteNotFound({ code: 'favorite_not_found' });
    }
  });

  const foods = Effect.fn('Favorites.foods')(function* (userId: string, query?: string) {
    const [pinned, recent] = yield* Effect.all(
      [repository.list(userId, 'food'), repository.recentFoods(userId, query, RECENT_ITEMS)],
      { concurrency: 'unbounded' },
    );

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
      if (found.size >= SUGGESTIONS) break;
    }

    return [...found.values()].slice(0, SUGGESTIONS);
  });

  return { list: repository.list, pin, retouch, unpin, used, foods };
}
