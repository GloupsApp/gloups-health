import { BadRequestException, ForbiddenException, ServiceUnavailableException } from '../http/errors';
import { Logger } from '../logger';
import { eventStream, typedEvent } from '../ai/sse';
import { z } from 'zod';
import type { PhotoAnalysisService } from './photo-analysis.service';
import type { RouteRegistrar } from '../http/router';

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

export function registerPhotoAnalysisRoutes(routes: RouteRegistrar, photos: PhotoAnalysisService): void {
  const logger = new Logger('PhotoAnalysisRoutes');

  function decode(base64: string): Buffer {
    const image = Buffer.from(base64, 'base64');
    if (image.byteLength === 0) throw new BadRequestException('invalid_image');
    if (image.byteLength > MAX_IMAGE_BYTES) throw new BadRequestException('image_too_large');
    return image;
  }

  /**
   * The replay path for meals that were queued offline: nobody is watching, so
   * there is no point streaming.
   */
  routes.authenticated(
    'POST',
    '/analysis/photo-blocking',
    async ({ userId, body }) => {
      const parsed = analysePhotoSchema.safeParse(body);
      if (!parsed.success) throw new BadRequestException('invalid_body');

      const image = decode(parsed.data.image);

      for await (const event of photos.analyse({
        userId,
        image,
        mediaType: parsed.data.mediaType,
        eatenAt: parsed.data.eatenAt ?? new Date(),
        note: parsed.data.note,
        depth: parsed.data.depth,
        requestId: parsed.data.requestId,
      })) {
        if (event.type === 'done') return { meal: event.meal };
        // Same codes as the streaming path, so a replay fails the way a live
        // analysis would rather than looking like a malformed request.
        if (event.type === 'error') {
          if (event.code === 'quota_exhausted') throw new ForbiddenException({ code: event.code });
          if (event.code === 'no_food') throw new BadRequestException({ code: event.code });
          throw new ServiceUnavailableException({ code: event.code });
        }
      }

      throw new BadRequestException('analysis_failed');
    },
    { body: true },
  );

  /**
   * Server-sent events rather than a single response: the waiting screen shows
   * each food as it is recognised, which is what makes eight seconds bearable.
   */
  routes.authenticated(
    'POST',
    '/analysis/photo',
    ({ userId, body }) => {
      const parsed = analysePhotoSchema.safeParse(body);
      if (!parsed.success) throw new BadRequestException('invalid_body');

      const image = decode(parsed.data.image);

      const started = Date.now();
      let firstItem: number | null = null;
      return eventStream(
        photos.analyse({
          userId,
          image,
          mediaType: parsed.data.mediaType,
          eatenAt: parsed.data.eatenAt ?? new Date(),
          note: parsed.data.note,
          depth: parsed.data.depth,
          requestId: parsed.data.requestId,
        }),
        {
          event(value) {
            if (value.type === 'item' && firstItem === null) firstItem = Date.now() - started;
            if (value.type === 'done') {
              logger.log(`photo: first item ${firstItem ?? '-'} ms, done ${Date.now() - started} ms`);
            }
            return typedEvent(value);
          },
        },
      );
    },
    { body: true },
  );
}
