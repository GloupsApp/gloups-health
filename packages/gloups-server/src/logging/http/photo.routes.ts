import { Effect } from 'effect';
import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '../../http/errors';
import { Logger } from '../../logger';
import { eventStream, typedEvent } from '../../ai/sse';
import type { UserId } from '../../shared/domain/user-id';
import type { Analysis } from '../application/analysis';
import type { MealUpstream } from '../domain/errors';
import type { AnalysePhotoRequest } from './analysis.api';

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const logger = new Logger('PhotoAnalysisRoutes');

const readPhoto = Effect.fn('readPhoto')(function* (userId: UserId, request: AnalysePhotoRequest) {
  const image = Buffer.from(request.image, 'base64');
  if (image.byteLength === 0) return yield* Effect.fail(new BadRequestException('invalid_image'));
  if (image.byteLength > MAX_IMAGE_BYTES)
    return yield* Effect.fail(new BadRequestException('image_too_large'));
  return { ...request, userId, image, eatenAt: request.eatenAt ?? new Date() };
});

function upstream(error: MealUpstream) {
  return error.cause;
}

export const analysePhoto = Effect.fn('POST /analysis/photo-blocking')(function* (
  photos: Analysis['Service'],
  userId: UserId,
  request: AnalysePhotoRequest,
) {
  const input = yield* readPhoto(userId, request);
  const result = yield* photos.analysePhoto(input, () => Effect.void).pipe(Effect.mapError(upstream));
  if (result.type === 'done') return { meal: result.meal };

  const code = result.code;
  if (code === 'quota_exhausted') return yield* Effect.fail(new ForbiddenException({ code }));
  if (code === 'no_food') return yield* Effect.fail(new BadRequestException({ code }));
  return yield* Effect.fail(new ServiceUnavailableException({ code }));
});

export const analysePhotoStream = Effect.fn('POST /analysis/photo')(function* (
  photos: Analysis['Service'],
  userId: UserId,
  request: AnalysePhotoRequest,
) {
  const input = yield* readPhoto(userId, request);
  return yield* eventStream((send) =>
    Effect.gen(function* () {
      const started = Date.now();
      let firstItem: number | undefined;
      const result = yield* photos
        .analysePhoto(input, (value) =>
          Effect.sync(() => {
            firstItem ??= Date.now() - started;
          }).pipe(Effect.andThen(send(typedEvent(value)))),
        )
        .pipe(Effect.mapError(upstream));
      if (result.type === 'done') {
        yield* logger.log(`photo: first item ${firstItem ?? '-'} ms, done ${Date.now() - started} ms`);
      }
      yield* send(typedEvent(result));
    }),
  );
});
