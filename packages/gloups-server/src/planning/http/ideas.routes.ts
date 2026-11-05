import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { AiAnswerError } from '../../ai/errors';
import { eventStream, typedEvent } from '../../ai/sse';
import { GloupsApi } from '../../http/api';
import { HttpException } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import type { Ideas } from '../application/ideas';

export function ideasRoutes(ideas: Ideas['Service']) {
  return HttpApiBuilder.group(GloupsApi, 'ideas', (handlers) =>
    /**
     * Server-sent events rather than one response: three meals take the better
     * part of a minute to write, and a sheet that shows the first after a few
     * seconds is a different thing from a spinner.
     */
    handlers.handle('ask', ({ payload }) =>
      CurrentUser.use((userId) =>
        eventStream(
          (send) =>
            ideas
              .stream(userId, payload.mealType, payload.date, (value) => send(typedEvent(value)))
              .pipe(Effect.mapError(() => new AiAnswerError({ workflow: 'ideas' }))),
          {
            heartbeat: 'still thinking',
            onError(error) {
              const code = error instanceof HttpException ? error.getResponse().code : undefined;
              return typeof code === 'string' ? code : 'stream_failed';
            },
          },
        ),
      ),
    ),
  );
}
