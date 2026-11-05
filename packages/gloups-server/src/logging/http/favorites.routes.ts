import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../../http/api';
import { NotFoundException } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { respond } from '../../http/request';
import type { Favorites } from '../application/favorites';
import type { FavoriteNotFound, ItemNotFound, MealNotFound } from '../domain/errors';

const CODE = {
  FavoriteNotFound: 'favorite_not_found',
  ItemNotFound: 'item_not_found',
  MealNotFound: 'meal_not_found',
} as const;

/** The one place a favourite failure takes on an HTTP shape. */
function httpFailure(error: FavoriteNotFound | ItemNotFound | MealNotFound) {
  return new NotFoundException(CODE[error._tag]);
}

export function favoritesRoutes(favorites: Favorites['Service']) {
  return HttpApiBuilder.group(GloupsApi, 'favorites', (handlers) =>
    handlers
      .handle('list', () =>
        Effect.gen(function* () {
          return respond(yield* favorites.list(yield* CurrentUser));
        }),
      )
      .handle('pin', ({ payload }) =>
        Effect.gen(function* () {
          const favorite = yield* favorites.pin(yield* CurrentUser, payload).pipe(Effect.mapError(httpFailure));
          return respond(favorite, 201);
        }),
      )
      .handle('retouch', ({ params, payload }) =>
        Effect.gen(function* () {
          const favorite = yield* favorites
            .retouch(yield* CurrentUser, params.id, payload)
            .pipe(Effect.mapError(httpFailure));
          return respond(favorite);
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
          const foods = yield* favorites.foods(
            yield* CurrentUser,
            needle.length < 2 ? undefined : needle,
          );
          return respond(foods);
        }),
      ),
  );
}
