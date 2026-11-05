import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { weekRequestSchema } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';
import { EventStream } from '../../http/schemas';
import { UnprocessableEntityBody, UpstreamRefusals } from '../../http/errors';

export const weekApi = HttpApiGroup.make('week')
  .add(HttpApiEndpoint.post('plan', '/week', { error: [UnprocessableEntityBody, ...UpstreamRefusals], success: EventStream, payload: weekRequestSchema }))
  .middleware(Authenticated);
