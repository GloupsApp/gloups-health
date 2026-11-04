import { Effect, Layer, Schema } from 'effect';
import { HttpApiBuilder, type HttpApiEndpoint } from 'effect/http-api';
import { PinFavorite, RetouchFavorite } from '../../core/favorites/Favorite';
import { makeFavorites, type FavoriteNotFound } from '../../core/favorites/Favorites';
import { FavoritesRepository, type FavoritesPersistenceError } from '../../core/favorites/FavoritesRepository';
import { BadRequestException, NotFoundException } from '../../src/http/errors';
import { routeFailure, type routeRegistrar } from '../../src/http/router';
import { FavoriteRequest, FavoritesApi, FavoritesRequestMiddleware } from '../Definitions/FavoritesApi';

const decodePin = Schema.decodeUnknownEffect(PinFavorite);
const decodeRetouch = Schema.decodeUnknownEffect(RetouchFavorite);
const invalidBody = () => new BadRequestException('invalid_body');

function respond<A, R>(
  endpoint: HttpApiEndpoint.Top,
  effect: Effect.Effect<A, FavoriteNotFound | FavoritesPersistenceError | BadRequestException, R>,
) {
  return effect.pipe(
    Effect.catchTag('FavoriteNotFound', ({ code }) => Effect.fail(new NotFoundException(code))),
    Effect.catchCause((cause) => routeFailure(cause, endpoint.method, endpoint.path)),
  );
}

const favoritesHandlers = HttpApiBuilder.group(FavoritesApi, 'favorites', (handlers) =>
  Effect.gen(function* () {
    const favorites = makeFavorites(yield* FavoritesRepository);

    return handlers
      .handle('list', ({ endpoint }) =>
        respond(endpoint, FavoriteRequest.use(({ userId }) => favorites.list(userId))),
      )
      // The shared request middleware has already read and decompressed the body.
      .handleRaw('pin', ({ endpoint }) =>
        respond(
          endpoint,
          Effect.gen(function* () {
            const { userId, body } = yield* FavoriteRequest;
            const input = yield* decodePin(body).pipe(Effect.mapError(invalidBody));
            return yield* favorites.pin(userId, input);
          }),
        ),
      )
      .handleRaw('retouch', ({ endpoint, params: { id } }) =>
        respond(
          endpoint,
          Effect.gen(function* () {
            const { userId, body } = yield* FavoriteRequest;
            const patch = yield* decodeRetouch(body).pipe(Effect.mapError(invalidBody));
            return yield* favorites.retouch(userId, id, patch);
          }),
        ),
      )
      .handle('used', ({ endpoint, params: { id } }) =>
        respond(endpoint, FavoriteRequest.use(({ userId }) => favorites.used(userId, id))),
      )
      .handle('unpin', ({ endpoint, params: { id } }) =>
        respond(endpoint, FavoriteRequest.use(({ userId }) => favorites.unpin(userId, id))),
      )
      .handle('foods', ({ endpoint, query: { q } }) => {
        const needle = q?.[0]?.trim() ?? '';
        return respond(
          endpoint,
          FavoriteRequest.use(({ userId }) => favorites.foods(userId, needle.length < 2 ? undefined : needle)),
        );
      });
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
