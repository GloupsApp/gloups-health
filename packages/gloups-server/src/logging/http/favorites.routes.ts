import { Effect } from 'effect';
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
  return new NotFound({ message: CODE[error._tag] });
}

export const favoritesRoutes = HttpApiBuilder.group(
  GloupsApi,
  'favorites',
  Effect.fnUntraced(function* (handlers) {
    const favorites = yield* Favorites;

    return handlers
      .handle('list', () =>
        Effect.gen(function* () {
          return yield* favorites.list(yield* CurrentUser);
        }),
      )
      .handle('pin', ({ payload }) =>
        Effect.gen(function* () {
          return yield* favorites.pin(yield* CurrentUser, payload).pipe(Effect.mapError(httpFailure));
        }),
      )
      .handle('retouch', ({ params, payload }) =>
        Effect.gen(function* () {
          return yield* favorites
            .retouch(yield* CurrentUser, params.id, payload)
            .pipe(Effect.mapError(httpFailure));
        }),
      )
      .handle('used', ({ params }) =>
        Effect.gen(function* () {
          yield* favorites.used(yield* CurrentUser, params.id).pipe(Effect.mapError(httpFailure));
        }),
      )
      .handle('unpin', ({ params }) =>
        Effect.gen(function* () {
          yield* favorites.unpin(yield* CurrentUser, params.id).pipe(Effect.mapError(httpFailure));
        }),
      )
      .handle('foods', ({ query }) =>
        Effect.gen(function* () {
          const needle = query.q?.trim() ?? '';
          return yield* favorites.foods(yield* CurrentUser, needle.length < 2 ? undefined : needle);
        }),
      );
  }),
);
