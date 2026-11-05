import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { progressSchema } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';

export const progressApi = HttpApiGroup.make('progress')
  .add(HttpApiEndpoint.get('report', '/progress', { success: progressSchema }))
  .add(HttpApiEndpoint.post('seen', '/objective/seen'))
  .add(HttpApiEndpoint.post('undo', '/objective/undo'))
  .middleware(Authenticated);
