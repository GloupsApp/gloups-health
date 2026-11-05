import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { isoDateSchema } from '@gloups/contracts';
import { Authenticated, Public } from '../../http/middleware';
import { CoercedDate, QueryText, between, integerBetween, list } from '../../http/schemas';
import { fromZod } from '../../http/zod-bridge';
import { WeightEntryId } from '../domain/health';

const Kg = between(20, 400);

const Sync = Schema.Struct({
  activity: list(
    Schema.Struct({
      date: fromZod(isoDateSchema),
      activeKcal: integerBetween(0, 20000),
      steps: integerBetween(0, 200000),
    }),
    0,
    90,
  ),
  // Two years of daily readings, what the phone sends on its first sync.
  weights: list(Schema.Struct({ measuredAt: CoercedDate, kg: Kg }), 0, 800),
});

const params = { id: WeightEntryId };

export const healthApi = HttpApiGroup.make('health')
  .add(HttpApiEndpoint.get('status', '/health').middleware(Public))
  .add(HttpApiEndpoint.post('sync', '/health/sync', { payload: Sync }).middleware(Authenticated))
  .add(
    HttpApiEndpoint.post('record', '/health/weight', {
      payload: Schema.Struct({ kg: Kg, measuredAt: Schema.optionalKey(CoercedDate) }),
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.get('weights', '/health/weight', {
      query: { days: Schema.optionalKey(QueryText) },
    }).middleware(Authenticated),
  )
  .add(
    HttpApiEndpoint.patch('edit', '/health/weight/:id', {
      params,
      payload: Schema.Struct({ kg: Kg }),
    }).middleware(Authenticated),
  )
  .add(HttpApiEndpoint.delete('remove', '/health/weight/:id', { params }).middleware(Authenticated));
