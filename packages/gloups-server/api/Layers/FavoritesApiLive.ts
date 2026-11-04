import { Effect, Layer, Option, Schema } from 'effect';
import { HttpApiBuilder, type HttpApiEndpoint } from 'effect/http-api';
import { PinFavorite, RetouchFavorite } from '../../core/favorites/Favorite';
import { reviseFavorite, snapshotFavorite, suggestFoods } from '../../core/favorites/Favorites';
import { FavoritesRepository } from '../../persistence/Services/FavoritesRepository';
import { BadRequestException, NotFoundException } from '../../src/http/errors';
import { routeFailure, type routeRegistrar } from '../../src/http/router';
import { FavoriteRequest, FavoritesApi, FavoritesRequestMiddleware } from '../Definitions/FavoritesApi';

const decodePin = Schema.decodeUnknownEffect(PinFavorite);
const decodeRetouch = Schema.decodeUnknownEffect(RetouchFavorite);
const invalidBody = () => new BadRequestException('invalid_body');
const RECENT_ITEMS = 300;

function respond<A, E, R>(endpoint: HttpApiEndpoint.Top, effect: Effect.Effect<A, E, R>) {
  return effect.pipe(Effect.catchCause((cause) => routeFailure(cause, endpoint.method, endpoint.path)));
}

const favoritesHandlers = HttpApiBuilder.group(FavoritesApi, 'favorites', (handlers) =>
  Effect.gen(function* () {
    const repository = yield* FavoritesRepository;

    return handlers
      .handle('list', ({ endpoint }) =>
        respond(endpoint, FavoriteRequest.use(({ userId }) => repository.list(userId))),
      )
      // The shared request middleware has already read and decompressed the body.
      .handleRaw('pin', ({ endpoint }) =>
        respond(
          endpoint,
          Effect.gen(function* () {
            const { userId, body } = yield* FavoriteRequest;
            const input = yield* decodePin(body).pipe(Effect.mapError(invalidBody));
            const meal = yield* repository.findSourceMeal(userId, input.mealId);
            if (Option.isNone(meal)) return yield* Effect.fail(new NotFoundException('meal_not_found'));

            const snapshot = snapshotFavorite(meal.value, input.itemId);
            if (Option.isNone(snapshot)) return yield* Effect.fail(new NotFoundException('item_not_found'));
            return yield* repository.create(userId, snapshot.value);
          }),
        ),
      )
      .handleRaw('retouch', ({ endpoint, params: { id } }) =>
        respond(
          endpoint,
          Effect.gen(function* () {
            const { userId, body } = yield* FavoriteRequest;
            const patch = yield* decodeRetouch(body).pipe(Effect.mapError(invalidBody));
            const updated = yield* repository.revise(userId, id, (existing) => reviseFavorite(existing, patch));
            if (Option.isNone(updated)) return yield* Effect.fail(new NotFoundException('favorite_not_found'));
            return updated.value;
          }),
        ),
      )
      .handle('used', ({ endpoint, params: { id } }) =>
        respond(
          endpoint,
          Effect.gen(function* () {
            const { userId } = yield* FavoriteRequest;
            if (!(yield* repository.recordUse(userId, id))) {
              return yield* Effect.fail(new NotFoundException('favorite_not_found'));
            }
          }),
        ),
      )
      .handle('unpin', ({ endpoint, params: { id } }) =>
        respond(
          endpoint,
          Effect.gen(function* () {
            const { userId } = yield* FavoriteRequest;
            if (!(yield* repository.remove(userId, id))) {
              return yield* Effect.fail(new NotFoundException('favorite_not_found'));
            }
          }),
        ),
      )
      .handle('foods', ({ endpoint, query: { q } }) =>
        respond(
          endpoint,
          Effect.gen(function* () {
            const { userId } = yield* FavoriteRequest;
            const needle = q?.[0]?.trim() ?? '';
            const query = needle.length < 2 ? undefined : needle;
            const [pinned, recent] = yield* Effect.all(
              [repository.list(userId, 'food'), repository.recentFoods(userId, query, RECENT_ITEMS)],
              { concurrency: 'unbounded' },
            );
            return suggestFoods(pinned, recent, query);
          }),
        ),
      );
  }),
);

export function favoritesApiLive(
  withAuthenticatedRequest: ReturnType<typeof routeRegistrar>['withAuthenticatedRequest'],
) {
  const middleware = Layer.succeed(FavoritesRequestMiddleware, (handler, { endpoint }) =>
    withAuthenticatedRequest(endpoint.method, endpoint.path, (userId, body) =>
      Effect.provideService(handler, FavoriteRequest, { userId, body }),
    ),
  );

  return HttpApiBuilder.layer(FavoritesApi).pipe(
    Layer.provide(favoritesHandlers),
    Layer.provide(middleware),
  );
}
