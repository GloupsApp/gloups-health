import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { shoppingInputSchema } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { QueryText } from '../../http/schemas';
import { fromZod } from '../../http/zod-bridge';
import { PlannedMealId } from '../domain/planned-meal';
import { ShoppingItemId } from '../domain/shopping';

const params = { id: ShoppingItemId };

export const shoppingApi = HttpApiGroup.make('shopping')
  .add(HttpApiEndpoint.get('list', '/shopping'))
  .add(HttpApiEndpoint.post('add', '/shopping', { payload: fromZod(shoppingInputSchema) }))
  .add(HttpApiEndpoint.post('addPlanned', '/shopping/planned/:id', { params: { id: PlannedMealId } }))
  .add(
    HttpApiEndpoint.patch('check', '/shopping/:id', {
      params,
      payload: Schema.Struct({ checked: Schema.Boolean }),
    }),
  )
  .add(HttpApiEndpoint.delete('remove', '/shopping/:id', { params }))
  .add(HttpApiEndpoint.delete('clear', '/shopping', { query: { only: Schema.optionalKey(QueryText) } }))
  .middleware(Authenticated);
