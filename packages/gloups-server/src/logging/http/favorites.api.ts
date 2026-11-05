import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { favoriteLineSchema } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { QueryText } from '../../http/schemas';
import { fromZod } from '../../http/zod-bridge';
import { FavoriteId } from '../domain/favorite';

const Retouch = Schema.Struct({
  title: Schema.optionalKey(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(80))),
  items: Schema.optionalKey(
    Schema.Array(fromZod(favoriteLineSchema)).check(Schema.isMinLength(1), Schema.isMaxLength(20)),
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
  .add(HttpApiEndpoint.get('list', '/favorites'))
  .add(HttpApiEndpoint.post('pin', '/favorites', { payload: Pin }))
  .add(HttpApiEndpoint.patch('retouch', '/favorites/:id', { params, payload: Retouch }))
  .add(HttpApiEndpoint.post('used', '/favorites/:id/used', { params }))
  .add(HttpApiEndpoint.delete('unpin', '/favorites/:id', { params }))
  .add(HttpApiEndpoint.get('foods', '/foods', { query: { q: Schema.optionalKey(QueryText) } }))
  .middleware(Authenticated);
