import { mobileEventBatchSchema } from '@gloups/contracts';
import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema } from 'effect/http-api';
import { Public } from '../http/middleware';

const Accepted = Schema.Struct({ accepted: Schema.Int }).pipe(HttpApiSchema.status(202));

export const mobileEventsApi = HttpApiGroup.make('telemetry')
  .add(HttpApiEndpoint.post('mobile', '/api/telemetry/mobile', { payload: mobileEventBatchSchema, success: Accepted }))
  .middleware(Public);
