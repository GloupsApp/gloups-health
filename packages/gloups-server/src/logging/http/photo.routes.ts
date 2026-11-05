import { Effect } from 'effect';
import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '../../http/errors';
import { Logger } from '../../logger';
import { eventStream, typedEvent } from '../../ai/sse';
import { z } from 'zod';
import type { RouteRegistrar } from '../../http/router';
import { UserId } from '../../shared/domain/user-id';
import type { Analysis } from '../application/analysis';
import type { MealUpstream } from '../domain/errors';

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

const analysePhotoSchema = z.object({
  requestId: z.string().min(8).max(64).optional(),
  image: z.string().min(64),
  mediaType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
  eatenAt: z.coerce.date().optional(),
  note: z.string().max(300).optional(),
  /** What the depth sensor measured, when the phone has one. */
  depth: z
    .object({ distanceCm: z.number().positive().max(300), frameWidthCm: z.number().positive().max(200) })
    .optional(),
});

const parsePhoto = Effect.fn('parsePhoto')(function* (userId: string, body: unknown) {
  const parsed = analysePhotoSchema.safeParse(body);
  if (!parsed.success) return yield* Effect.fail(new BadRequestException('invalid_body'));
  const image = Buffer.from(parsed.data.image, 'base64');
  if (image.byteLength === 0) return yield* Effect.fail(new BadRequestException('invalid_image'));
  if (image.byteLength > MAX_IMAGE_BYTES)
    return yield* Effect.fail(new BadRequestException('image_too_large'));
  return { ...parsed.data, userId: UserId.make(userId), image, eatenAt: parsed.data.eatenAt ?? new Date() };
});

function upstream(error: MealUpstream) {
  return error.cause;
}

export function registerPhotoAnalysisRoutes(routes: RouteRegistrar, photos: Analysis['Service']): void {
  const logger = new Logger('PhotoAnalysisRoutes');

  /** The replay path for meals that were queued offline. */
  routes.authenticated(
    'POST',
    '/analysis/photo-blocking',
    Effect.fn('POST /analysis/photo-blocking')(function* ({ userId, body }) {
      const input = yield* parsePhoto(userId, body);
      const result = yield* photos.analysePhoto(input, () => Effect.void).pipe(Effect.mapError(upstream));
      if (result.type === 'done') return { meal: result.meal };

      const code = result.code;
      if (code === 'quota_exhausted') return yield* Effect.fail(new ForbiddenException({ code }));
      if (code === 'no_food') return yield* Effect.fail(new BadRequestException({ code }));
      return yield* Effect.fail(new ServiceUnavailableException({ code }));
    }),
    { body: true },
  );

  /** The waiting screen shows each food as it is recognised. */
  routes.authenticated(
    'POST',
    '/analysis/photo',
    Effect.fn('POST /analysis/photo')(function* ({ userId, body }) {
      const input = yield* parsePhoto(userId, body);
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
            yield* logger.log(
              `photo: first item ${firstItem ?? '-'} ms, done ${Date.now() - started} ms`,
            );
          }
          yield* send(typedEvent(result));
        }),
      );
    }),
    { body: true },
  );
}
