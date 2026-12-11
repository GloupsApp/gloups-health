import { Effect, Schema } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { AiAnswerError } from '../../ai/errors';
import { eventStream, typedEvent } from '../../ai/sse';
import { GloupsApi } from '../../http/api';

import { Forbidden } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { RequestLanguage } from '../../shared/domain/language';
import { refuseUpstream } from '../../http/upstream';
import { Ideas } from '../application/ideas';

export const ideasRoutes = HttpApiBuilder.group(
  GloupsApi,
  'ideas',
  Effect.fnUntraced(function* (handlers) {
    const ideas = yield* Ideas;

    return (
      /**
       * Server-sent events rather than one response: three meals take the better
       * part of a minute to write, and a sheet that shows the first after a few
       * seconds is a different thing from a spinner.
       */
      handlers.handle('ask', ({ payload }) =>
        CurrentUser.use((userId) =>
          RequestLanguage.use((language) =>
            eventStream(
              (send) =>
                ideas
                  .stream(userId, payload.mealType, payload.date, language, (value) => send(typedEvent(value)))
                  .pipe(
                    Effect.catch((error) =>
                      error._tag === 'AccountGone' || error._tag === 'QuotaExhausted'
                        ? refuseUpstream(error)
                        : Effect.die(AiAnswerError.make({ workflow: 'ideas' })),
                    ),
                  ),
              {
                heartbeat: 'still thinking',
                onError(error) {
                  return Schema.is(Forbidden)(error) ? error.code : 'stream_failed';
                },
              },
            ),
          ),
        ),
      )
    );
  }),
);
