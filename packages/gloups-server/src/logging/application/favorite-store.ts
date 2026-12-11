import type { Favorite, FavoriteLine } from '@gloups/contracts';
import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import type { FavoriteId, NewFavorite, PinnableMeal } from '../domain/favorite';

/** Where favourites are kept. */
export class FavoriteStore extends Context.Service<
  FavoriteStore,
  {
    list(userId: UserId): Effect.Effect<Favorite[]>;
    meal(userId: UserId, mealId: string): Effect.Effect<PinnableMeal | undefined>;
    add(userId: UserId, favorite: NewFavorite): Effect.Effect<Favorite>;
    find(userId: UserId, id: FavoriteId): Effect.Effect<Favorite | undefined>;
    update(
      userId: UserId,
      id: FavoriteId,
      patch: { title: string; items: readonly FavoriteLine[]; totalKcal: number },
    ): Effect.Effect<Favorite>;
    /** Answers whether the favourite existed. */
    remove(userId: UserId, id: FavoriteId): Effect.Effect<boolean>;
    /** Answers whether the favourite existed. */
    countUse(userId: UserId, id: FavoriteId): Effect.Effect<boolean>;
    pinnedFoods(userId: UserId): Effect.Effect<Favorite[]>;
    recentLines(userId: UserId, query: string | undefined): Effect.Effect<FavoriteLine[]>;
  }
>()('@gloups/server/logging/application/favorite-store/FavoriteStore') {}
