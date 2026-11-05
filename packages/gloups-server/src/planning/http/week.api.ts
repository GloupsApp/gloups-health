import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { weekRequestSchema } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { fromZod } from '../../http/zod-bridge';

export const weekApi = HttpApiGroup.make('week')
  .add(HttpApiEndpoint.post('plan', '/week', { payload: fromZod(weekRequestSchema) }))
  .middleware(Authenticated);
