import { DateTime, Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../../http/api';
import { CurrentUser } from '../../http/middleware';
import { Analysis } from '../application/analysis';
import { refuseMeal } from './failures';
import { analysePhoto, analysePhotoStream } from './photo.routes';

export const analysisRoutes = HttpApiBuilder.group(
  GloupsApi,
  'analysis',
  Effect.fnUntraced(function* (handlers) {
    const analysis = yield* Analysis;

    return (
      handlers
        .handle('text', ({ payload }) =>
          CurrentUser.use((userId) =>
            DateTime.nowAsDate.pipe(
              Effect.flatMap((now) =>
                analysis.analyseText({
                  userId,
                  requestId: payload.requestId,
                  text: payload.text,
                  eatenAt: payload.eatenAt ?? now,
                  source: payload.source,
                }),
              ),
              Effect.catch(refuseMeal),
            ),
          ),
        )
        /** The replay path for meals that were queued offline. */
        .handle('photoBlocking', ({ payload }) =>
          CurrentUser.use((userId) => analysePhoto(analysis, userId, payload)),
        )
        /** The waiting screen shows each food as it is recognised. */
        .handle('photo', ({ payload }) =>
          CurrentUser.use((userId) => analysePhotoStream(analysis, userId, payload)),
        )
    );
  }),
);
