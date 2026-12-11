import { Effect, String as Str } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../../http/api';
import { NotFound } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { Favorites } from '../application/favorites';
import type { FavoriteNotFound, ItemNotFound, MealNotFound } from '../domain/errors';

const CODE = {
  FavoriteNotFound: 'favorite_not_found',
  ItemNotFound: 'item_not_found',
  MealNotFound: 'meal_not_found',
} as const;

/** The one place a favourite failure takes on an HTTP shape. */
function httpFailure(error: FavoriteNotFound | ItemNotFound | MealNotFound) {
  return NotFound.make({ message: CODE[error._tag] });
}

export const favoritesRoutes = HttpApiBuilder.group(
  GloupsApi,
  'favorites',
  Effect.fnUntraced(function* (handlers) {
    const favorites = yield* Favorites;

    return handlers
      .handle('list', () =>
        Effect.gen(function* () {
          const userId = yield* CurrentUser;
          return yield* favorites.list(userId);
        }),
      )
      .handle('pin', ({ payload }) =>
        Effect.gen(function* () {
          const userId = yield* CurrentUser;
          return yield* favorites.pin(userId, payload).pipe(Effect.mapError(httpFailure));
        }),
      )
      .handle('retouch', ({ params, payload }) =>
        Effect.gen(function* () {
          const userId = yield* CurrentUser;
          return yield* favorites.retouch(userId, params.id, payload).pipe(Effect.mapError(httpFailure));
        }),
      )
      .handle('used', ({ params }) =>
        Effect.gen(function* () {
          const userId = yield* CurrentUser;
          yield* favorites.used(userId, params.id).pipe(Effect.mapError(httpFailure));
        }),
      )
      .handle('unpin', ({ params }) =>
        Effect.gen(function* () {
          const userId = yield* CurrentUser;
          yield* favorites.unpin(userId, params.id).pipe(Effect.mapError(httpFailure));
        }),
      )
      .handle('foods', ({ query }) =>
        Effect.gen(function* () {
          const needle = query.q === undefined ? '' : Str.trim(query.q);
          const userId = yield* CurrentUser;
          return yield* favorites.foods(userId, needle.length < 2 ? undefined : needle);
        }),
      );
  }),
);
