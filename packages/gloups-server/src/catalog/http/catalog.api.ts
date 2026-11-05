import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { mealTypeSchema, coercedDate, positiveUpTo } from '@gloups/contracts';
import { Authenticated, Public } from '../../http/middleware';
import { QueryText, RequestId } from '../../http/schemas';

const Log = Schema.Struct({
  requestId: Schema.optionalKey(RequestId),
  barcode: Schema.String,
  grams: positiveUpTo(5000),
  eatenAt: Schema.optionalKey(coercedDate),
  mealType: Schema.optionalKey(mealTypeSchema),
});

const params = { code: Schema.String };

export const catalogApi = HttpApiGroup.make('catalog')
  .add(HttpApiEndpoint.get('manifest', '/catalog/offline/manifest').middleware(Authenticated))
  .add(HttpApiEndpoint.get('offlineFile', '/catalog/offline/catalog.sqlite').middleware(Authenticated))
  .add(HttpApiEndpoint.get('delta', '/catalog/offline/delta.json').middleware(Authenticated))
  .add(
    HttpApiEndpoint.get('search', '/catalog/search', {
      query: { q: Schema.optionalKey(QueryText) },
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('image', '/catalog/image/:code', {
      params,
      query: { size: Schema.optionalKey(QueryText) },
    }).middleware(Public),
  )
  .add(HttpApiEndpoint.get('barcode', '/catalog/barcode/:code', { params }).middleware(Authenticated))
  .add(
    HttpApiEndpoint.get('alternatives', '/catalog/barcode/:code/alternatives', {
      params,
    }).middleware(Authenticated),
  )
  .add(HttpApiEndpoint.post('log', '/catalog/log', { payload: Log }).middleware(Authenticated));
