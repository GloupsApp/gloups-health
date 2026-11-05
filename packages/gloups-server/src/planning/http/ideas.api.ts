import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { isoDateSchema, mealTypeSchema } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { EventStream } from '../../http/schemas';
import { UpstreamRefusals } from '../../http/errors';

const Ask = Schema.Struct({ date: isoDateSchema, mealType: mealTypeSchema });

export const ideasApi = HttpApiGroup.make('ideas')
  .add(HttpApiEndpoint.post('ask', '/ideas', { error: UpstreamRefusals, success: EventStream, payload: Ask }))
  .middleware(Authenticated);
