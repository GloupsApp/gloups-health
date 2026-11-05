import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { batchRequestSchema } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { fromZod } from '../../http/zod-bridge';
import { BatchId } from '../domain/batch';

const params = { id: BatchId };

const Swap = Schema.Struct({
  recipe: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});

export const batchApi = HttpApiGroup.make('batch')
  .add(HttpApiEndpoint.post('compose', '/batch', { payload: fromZod(batchRequestSchema) }))
  .add(HttpApiEndpoint.post('swap', '/batch/:id/swap', { params, payload: Swap }))
  .add(HttpApiEndpoint.get('draft', '/batch/draft'))
  .add(HttpApiEndpoint.get('current', '/batch/current'))
  .add(HttpApiEndpoint.post('confirm', '/batch/:id/confirm', { params }))
  .add(HttpApiEndpoint.delete('remove', '/batch/:id', { params }))
  .middleware(Authenticated);
