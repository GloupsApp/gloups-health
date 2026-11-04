import { Context, Schema } from 'effect';
import { HttpApi, HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware, HttpApiSchema } from 'effect/http-api';
import { Favorite, FoodSuggestion, PinFavorite, RetouchFavorite } from '../../core/favorites/Favorite';

export class FavoriteRequest extends Context.Service<FavoriteRequest, { userId: string; body: unknown }>()(
  'mioum/FavoriteRequest',
) {}

function errorResponse<const Status extends number, const Label extends string>(status: Status, label: Label) {
  return Schema.Struct({
    statusCode: Schema.Literal(status),
    message: Schema.String,
    error: Schema.Literal(label),
  }).pipe(HttpApiSchema.status(status));
}

const badRequest = errorResponse(400, 'Bad Request');
const notFound = errorResponse(404, 'Not Found');

export class FavoritesRequestMiddleware extends HttpApiMiddleware.Service<
  FavoritesRequestMiddleware,
  { provides: FavoriteRequest }
>()('mioum/FavoritesRequestMiddleware', { error: errorResponse(401, 'Unauthorized') }) {}

const params = { id: Schema.String };

const favorites = HttpApiGroup.make('favorites')
  .add(
    HttpApiEndpoint.get('list', '/favorites', { success: Schema.Array(Favorite) }),
    HttpApiEndpoint.post('pin', '/favorites', {
      payload: PinFavorite,
      success: Favorite.pipe(HttpApiSchema.status(201)),
      error: [badRequest, notFound],
    }),
    HttpApiEndpoint.patch('retouch', '/favorites/:id', {
      params,
      payload: RetouchFavorite,
      success: Favorite,
      error: [badRequest, notFound],
    }),
    HttpApiEndpoint.post('used', '/favorites/:id/used', {
      params,
      success: HttpApiSchema.NoContent,
      error: notFound,
    }),
    HttpApiEndpoint.delete('unpin', '/favorites/:id', {
      params,
      success: HttpApiSchema.NoContent,
      error: notFound,
    }),
    HttpApiEndpoint.get('foods', '/foods', {
      query: { q: Schema.optional(Schema.Array(Schema.String)) },
      success: Schema.Array(FoodSuggestion),
    }),
  )
  .middleware(FavoritesRequestMiddleware);

export const FavoritesApi = HttpApi.make('FavoritesApi').add(favorites);
