import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { weekRequestSchema } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';

export const weekApi = HttpApiGroup.make('week')
  .add(HttpApiEndpoint.post('plan', '/week', { payload: weekRequestSchema }))
  .middleware(Authenticated);
