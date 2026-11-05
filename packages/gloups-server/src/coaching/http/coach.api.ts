import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup } from 'effect/http-api';
import { tipActionSchema, text } from '@gloups/contracts';
import { Authenticated } from '../../http/middleware';

const params = { id: Schema.String };

export const coachApi = HttpApiGroup.make('coach')
  .add(HttpApiEndpoint.get('messages', '/coach/messages'))
  .add(HttpApiEndpoint.delete('clear', '/coach/messages'))
  .add(HttpApiEndpoint.post('plate', '/coach/messages/:id/plate', { params }))
  .add(
    HttpApiEndpoint.post('ask', '/coach/messages', {
      payload: Schema.Struct({ text: text(2, 500) }),
    }),
  )
  .add(HttpApiEndpoint.post('tips', '/meals/:id/tips', { params }))
  .add(HttpApiEndpoint.post('applyTip', '/meals/:id/tips/apply', { params, payload: tipActionSchema }))
  .middleware(Authenticated);
