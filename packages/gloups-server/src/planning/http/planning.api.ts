import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { Authenticated } from '../../http/middleware';
import { QueryText } from '../../http/schemas';
import { PlannedMealId } from '../domain/planned-meal';

const range = { from: Schema.optionalKey(QueryText), to: Schema.optionalKey(QueryText) };
const params = { id: PlannedMealId };

export const plannedApi = HttpApiGroup.make('planned')
  .add(HttpApiEndpoint.get('list', '/planned', { query: range }))
  .add(HttpApiEndpoint.post('plan', '/planned', { payload: Schema.Any }))
  .add(HttpApiEndpoint.delete('clear', '/planned', { query: range }))
  .add(HttpApiEndpoint.delete('remove', '/planned/:id', { params }))
  .add(HttpApiEndpoint.post('eaten', '/planned/:id/eaten', { params }))
  .middleware(Authenticated);
