import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../../http/api';
import { BadRequestException } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { created } from '../../http/request';
import { UserId } from '../../shared/domain/user-id';
import type { Analysis } from '../application/analysis';
import type { TextRequest } from '../application/estimations';
import type { MealUpstream, NotFood } from '../domain/errors';
import { analysePhoto, analysePhotoStream } from './photo.routes';

/** A refusal from outside comes back whole: the coach tells a spent quota by its class. */
function httpFailure(error: MealUpstream | NotFood): Error {
  return error._tag === 'NotFood' ? new BadRequestException('not_food') : error.cause;
}

/** The shape routes and other services use: HTTP failures and plain ids. */
export function analysisService(analysis: Analysis['Service']) {
  return {
    analyseText: (input: Omit<TextRequest, 'userId'> & { userId: string }) =>
      analysis.analyseText({ ...input, userId: UserId.make(input.userId) }).pipe(Effect.mapError(httpFailure)),
  };
}

export type AnalysisService = ReturnType<typeof analysisService>;

export function analysisRoutes(analysis: AnalysisService, photos: Analysis['Service']) {
  return HttpApiBuilder.group(GloupsApi, 'analysis', (handlers) =>
    handlers
      .handle('text', ({ payload }) =>
        CurrentUser.use((userId) =>
          analysis.analyseText({
            userId,
            requestId: payload.requestId,
            text: payload.text,
            eatenAt: payload.eatenAt ?? new Date(),
            source: payload.source,
          }),
        ).pipe(created),
      )
      /** The replay path for meals that were queued offline. */
      .handle('photoBlocking', ({ payload }) =>
        CurrentUser.use((userId) => analysePhoto(photos, userId, payload)).pipe(created),
      )
      /** The waiting screen shows each food as it is recognised. */
      .handle('photo', ({ payload }) =>
        CurrentUser.use((userId) => analysePhotoStream(photos, userId, payload)),
      ),
  );
}
