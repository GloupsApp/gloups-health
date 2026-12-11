import { Clock, DateTime, Effect } from 'effect';
import { BadRequest, Forbidden, Unavailable, Rejected } from '../../http/errors';
import { eventStream, typedEvent } from '../../ai/sse';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import type { Analysis } from '../application/analysis';
import { refuseMeal } from './failures';
import type { AnalysePhotoRequest } from './analysis.api';

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

const readPhoto = Effect.fn('readPhoto')(function* (
  userId: UserId,
  language: Language,
  request: AnalysePhotoRequest,
) {
  const image = Buffer.from(request.image, 'base64');
  if (image.byteLength === 0) return yield* BadRequest.make({ message: 'invalid_image' });
  if (image.byteLength > MAX_IMAGE_BYTES)
    return yield* BadRequest.make({ message: 'image_too_large' });
  return { ...request, userId, language, image, eatenAt: request.eatenAt ?? (yield* DateTime.nowAsDate) };
});

export const analysePhoto = Effect.fn('POST /analysis/photo-blocking')(function* (
  photos: Analysis['Service'],
  userId: UserId,
  language: Language,
  request: AnalysePhotoRequest,
) {
  const input = yield* readPhoto(userId, language, request);
  const result = yield* photos.analysePhoto(input, () => Effect.void).pipe(Effect.catch(refuseMeal));
  if (result.type === 'done') return { meal: result.meal };

  const code = result.code;
  if (code === 'quota_exhausted') return yield* Forbidden.make({ code });
  if (code === 'no_food') return yield* Rejected.make({ code });
  return yield* Unavailable.make({ code });
});

export const analysePhotoStream = Effect.fn('POST /analysis/photo')(function* (
  photos: Analysis['Service'],
  userId: UserId,
  language: Language,
  request: AnalysePhotoRequest,
) {
  const input = yield* readPhoto(userId, language, request);
  return yield* eventStream((send) =>
    Effect.gen(function* () {
      const started = yield* Clock.currentTimeMillis;
      let firstItem: number | undefined;
      const result = yield* photos
        .analysePhoto(input, (value) =>
          Clock.currentTimeMillis.pipe(
            Effect.tap((now) =>
              Effect.sync(() => {
                firstItem ??= now - started;
              }),
            ),
            Effect.andThen(send(typedEvent(value))),
          ),
        )
        .pipe(Effect.catch(refuseMeal));
      if (result.type === 'done') {
        const done = (yield* Clock.currentTimeMillis) - started;
        yield* Effect.logInfo(`photo: first item ${firstItem ?? '-'} ms, done ${done} ms`);
      }
      yield* send(typedEvent(result));
    }),
  );
});
