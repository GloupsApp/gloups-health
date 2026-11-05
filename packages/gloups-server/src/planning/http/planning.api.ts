import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { mealSchema, plannedListSchema, plannedMealSchema } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { QueryText, created } from '../../http/schemas';
import { PlannedMealId } from '../domain/planned-meal';
import { BadRequestBody, NotFoundBody } from '../../http/errors';

const range = { from: Schema.optionalKey(QueryText), to: Schema.optionalKey(QueryText) };
const params = { id: PlannedMealId };

export const plannedApi = HttpApiGroup.make('planned')
  .add(HttpApiEndpoint.get('list', '/planned', { error: BadRequestBody, success: plannedListSchema, query: range }))
  .add(HttpApiEndpoint.post('plan', '/planned', { error: [BadRequestBody, NotFoundBody], success: created(plannedMealSchema), payload: Schema.Any }))
  .add(HttpApiEndpoint.delete('clear', '/planned', { error: BadRequestBody, query: range }))
  .add(HttpApiEndpoint.delete('remove', '/planned/:id', { error: NotFoundBody, params }))
  .add(HttpApiEndpoint.post('eaten', '/planned/:id/eaten', { error: NotFoundBody, success: created(mealSchema), params }))
  .middleware(Authenticated);
