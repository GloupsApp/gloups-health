import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { favoriteLineSchema, favoriteSchema, foodSuggestionSchema, list } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { QueryText, created } from '../../http/schemas';
import { FavoriteId } from '../domain/favorite';
import { NotFoundBody } from '../../http/errors';

const Retouch = Schema.Struct({
  title: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80))),
  items: Schema.optionalKey(
    Schema.Array(favoriteLineSchema).check(Schema.isMinLength(1), Schema.isMaxLength(20)),
  ),
}).check(
  Schema.makeFilter((patch) => patch.title !== undefined || patch.items !== undefined, {
    message: 'empty_patch',
  }),
);

const Pin = Schema.Struct({
  mealId: Schema.NonEmptyString,
  /** Given to pin one food of that meal rather than the whole meal. */
  itemId: Schema.optionalKey(Schema.NonEmptyString),
});

const params = { id: FavoriteId };

export const favoritesApi = HttpApiGroup.make('favorites')
  .add(HttpApiEndpoint.get('list', '/favorites', { success: list(favoriteSchema) }))
  .add(HttpApiEndpoint.post('pin', '/favorites', { error: NotFoundBody, success: created(favoriteSchema), payload: Pin }))
  .add(HttpApiEndpoint.patch('retouch', '/favorites/:id', { error: NotFoundBody, success: favoriteSchema, params, payload: Retouch }))
  .add(HttpApiEndpoint.post('used', '/favorites/:id/used', { params, error: NotFoundBody }))
  .add(HttpApiEndpoint.delete('unpin', '/favorites/:id', { params, error: NotFoundBody }))
  .add(HttpApiEndpoint.get('foods', '/foods', { success: list(foodSuggestionSchema), query: { q: Schema.optionalKey(QueryText) } }))
  .middleware(Authenticated);
