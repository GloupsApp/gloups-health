import type { Favorite, FavoriteLine, FoodSuggestion } from '@gloups/contracts';
import { Context, Effect, Layer } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import { FavoriteNotFound, ItemNotFound, MealNotFound } from '../domain/errors';
import { foodSuggestions, snapshot, totalKcal, type FavoriteId } from '../domain/favorite';
import { FavoriteStore } from './favorite-store';

export class Favorites extends Context.Service<
  Favorites,
  {
    list(userId: UserId): Effect.Effect<Favorite[]>;
    pin(
      userId: UserId,
      input: { mealId: string; itemId?: string },
    ): Effect.Effect<Favorite, MealNotFound | ItemNotFound>;
    /** A new name, or new lines: the snapshot is the person's to edit. */
    retouch(
      userId: UserId,
      id: FavoriteId,
      patch: { readonly title?: string; readonly items?: readonly FavoriteLine[] },
    ): Effect.Effect<Favorite, FavoriteNotFound>;
    unpin(userId: UserId, id: FavoriteId): Effect.Effect<void, FavoriteNotFound>;
    /** Counts one use, so what someone reaches for most rises to the top. */
    used(userId: UserId, id: FavoriteId): Effect.Effect<void, FavoriteNotFound>;
    foods(userId: UserId, query?: string): Effect.Effect<FoodSuggestion[]>;
  }
>()('@gloups/server/logging/application/favorites') {
  static readonly layer = Layer.effect(
    Favorites,
    Effect.gen(function* () {
      const store = yield* FavoriteStore;

      const list = Effect.fn('Favorites.list')(function* (userId: UserId) {
        return yield* store.list(userId);
      });

      const pin = Effect.fn('Favorites.pin')(function* (
        userId: UserId,
        input: { mealId: string; itemId?: string },
      ) {
        const meal = yield* store.meal(userId, input.mealId);
        if (meal === undefined) return yield* MealNotFound.make({});

        const favorite = snapshot(meal, input.itemId);
        if (favorite === null) return yield* ItemNotFound.make({});
        return yield* store.add(userId, favorite);
      });

      const retouch = Effect.fn('Favorites.retouch')(function* (
        userId: UserId,
        id: FavoriteId,
        patch: { readonly title?: string; readonly items?: readonly FavoriteLine[] },
      ) {
        const existing = yield* store.find(userId, id);
        if (existing === undefined) return yield* FavoriteNotFound.make({});

        const items = patch.items ?? existing.items;
        return yield* store.update(userId, id, {
          title: patch.title ?? existing.title,
          items,
          totalKcal: totalKcal(items),
        });
      });

      const unpin = Effect.fn('Favorites.unpin')(function* (userId: UserId, id: FavoriteId) {
        if (!(yield* store.remove(userId, id))) return yield* FavoriteNotFound.make({});
      });

      const used = Effect.fn('Favorites.used')(function* (userId: UserId, id: FavoriteId) {
        if (!(yield* store.countUse(userId, id))) return yield* FavoriteNotFound.make({});
      });

      const foods = Effect.fn('Favorites.foods')(function* (userId: UserId, query?: string) {
        const [pinned, recent] = yield* Effect.all(
          [store.pinnedFoods(userId), store.recentLines(userId, query)],
          { concurrency: 'unbounded' },
        );
        return foodSuggestions(pinned, recent, query);
      });

      return Favorites.of({ list, pin, retouch, unpin, used, foods });
    }),
  );
}
