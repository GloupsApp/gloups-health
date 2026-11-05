import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { shoppingInputSchema, shoppingItemSchema, shoppingListSchema } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { QueryText, created } from '../../http/schemas';
import { PlannedMealId } from '../domain/planned-meal';
import { ShoppingItemId } from '../domain/shopping';
import { NotFoundBody } from '../../http/errors';

const params = { id: ShoppingItemId };

export const shoppingApi = HttpApiGroup.make('shopping')
  .add(HttpApiEndpoint.get('list', '/shopping', { success: shoppingListSchema }))
  .add(HttpApiEndpoint.post('add', '/shopping', { success: created(shoppingItemSchema), payload: shoppingInputSchema }))
  .add(HttpApiEndpoint.post('addPlanned', '/shopping/planned/:id', { error: NotFoundBody, success: created(shoppingListSchema), params: { id: PlannedMealId } }))
  .add(
    HttpApiEndpoint.patch('check', '/shopping/:id', { error: NotFoundBody, success: shoppingItemSchema,
      params,
      payload: Schema.Struct({ checked: Schema.Boolean }),
    }),
  )
  .add(HttpApiEndpoint.delete('remove', '/shopping/:id', { error: NotFoundBody, params }))
  .add(HttpApiEndpoint.delete('clear', '/shopping', { query: { only: Schema.optionalKey(QueryText) } }))
  .middleware(Authenticated);
