import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { weekRequestSchema } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { EventStream } from '../../http/schemas';

export const weekApi = HttpApiGroup.make('week')
  .add(HttpApiEndpoint.post('plan', '/week', { success: EventStream, payload: weekRequestSchema }))
  .middleware(Authenticated);
