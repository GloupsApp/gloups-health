import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { batchRequestSchema, batchSchema } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { BatchId } from '../domain/batch';
import { EventStream, created } from '../../http/schemas';

const params = { id: BatchId };

const Swap = Schema.Struct({
  recipe: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

const Held = Schema.Struct({ batch: Schema.NullOr(batchSchema) });

export const batchApi = HttpApiGroup.make('batch')
  .add(HttpApiEndpoint.post('compose', '/batch', { success: EventStream, payload: batchRequestSchema }))
  .add(HttpApiEndpoint.post('swap', '/batch/:id/swap', { success: EventStream, params, payload: Swap }))
  .add(HttpApiEndpoint.get('draft', '/batch/draft', { success: Held }))
  .add(HttpApiEndpoint.get('current', '/batch/current', { success: Held }))
  .add(HttpApiEndpoint.post('confirm', '/batch/:id/confirm', { success: created(batchSchema), params }))
  .add(HttpApiEndpoint.delete('remove', '/batch/:id', { params }))
  .middleware(Authenticated);
