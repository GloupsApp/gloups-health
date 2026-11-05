import { randomBytes } from 'node:crypto';
import { rename, rm, stat } from 'node:fs/promises';
import { safeParse } from '@gloups/contracts';
import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import sharp from 'sharp';
import { GloupsApi } from '../../http/api';
import { BadRequestException, NotFoundException } from '../../http/errors';
import { streamFile } from '../../http/files';
import { CurrentUser } from '../../http/middleware';
import { created, ok } from '../../http/request';
import type { PhotoStorageService } from '../infrastructure/analysis/photo-storage.service';
import { THUMBNAIL_WIDTHS } from '../infrastructure/analysis/photo-storage.service';
import type { MealsService } from './meals';
import { RepeatBody } from './meals.api';

export function mealsRoutes(meals: MealsService, photos: PhotoStorageService) {
  const send = Effect.fn('sendMealPhoto')(function* (
    userId: string,
    mealId: string,
    photoId: string | undefined,
    width: string | undefined,
  ) {
    if (width !== undefined && !THUMBNAIL_WIDTHS.includes(width)) {
      return yield* Effect.fail(new BadRequestException('invalid_width'));
    }
    const key = yield* meals.photoKey(userId, mealId, photoId);
    if (key === null) return yield* Effect.fail(new NotFoundException('no_photo'));

    const original = photos.pathFor(key);
    const path = width === undefined ? original : `${original}.w${width}.jpg`;
    const exists = yield* Effect.tryPromise(() => stat(path)).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );
    if (!exists) {
      if (path === original) return yield* Effect.fail(new NotFoundException('photo_missing'));
      // Written aside and moved, so a reader never opens a half-written copy.
      const part = `${path}.${randomBytes(4).toString('hex')}.part`;
      yield* Effect.tryPromise({
        try: async () => {
          await sharp(original)
            .rotate()
            .resize({ width: Number(width), withoutEnlargement: true })
            .jpeg({ quality: 80, mozjpeg: true })
            .toFile(part);
          await rename(part, path);
        },
        catch: () => new NotFoundException('photo_missing'),
      }).pipe(
        Effect.tapError(() => Effect.tryPromise(() => rm(part, { force: true })).pipe(Effect.ignore)),
      );
    }

    return streamFile(path, {
      'content-type': 'image/jpeg',
      'cache-control':
        width === undefined ? 'private, max-age=86400' : 'private, max-age=31536000, immutable',
    });
  });

  return HttpApiBuilder.group(GloupsApi, 'meals', (handlers) =>
    handlers
      .handle('frequent', () => CurrentUser.use((userId) => meals.frequent(userId)).pipe(ok))
      .handle('create', ({ payload }) => CurrentUser.use((userId) => meals.create(userId, payload)).pipe(created))
      .handle('repeat', ({ params, payload }) =>
        CurrentUser.use((userId) => {
          const body = safeParse(RepeatBody, payload);
          const { requestId, mealType } = body.success ? body.data : {};
          return meals.repeat(userId, params.id, new Date(), requestId, mealType);
        }).pipe(created),
      )
      /**
       * Streamed from disk rather than inlined in the meal: a journal of ten meals
       * would otherwise carry ten images in one JSON payload. This is the first
       * photo, which is the one a thumbnail asks for.
       */
      .handle('photo', ({ params, query }) =>
        CurrentUser.use((userId) => send(userId, params.id, undefined, query.w)),
      )
      /** One photo of an occasion noted in several goes. */
      .handle('onePhoto', ({ params, query }) =>
        CurrentUser.use((userId) => send(userId, params.id, params.photoId, query.w)),
      )
      .handle('get', ({ params }) => CurrentUser.use((userId) => meals.get(userId, params.id)).pipe(ok))
      .handle('update', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.update(userId, params.id, payload)).pipe(ok),
      )
      .handle('remove', ({ params }) =>
        CurrentUser.use((userId) => meals.remove(userId, params.id)).pipe(Effect.asVoid),
      )
      .handle('swap', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.swapItem(userId, params.id, params.itemId, payload.name)).pipe(created),
      )
      .handle('confirm', ({ params }) =>
        CurrentUser.use((userId) => meals.confirmItem(userId, params.id, params.itemId)).pipe(created),
      )
      .handle('resize', ({ params, payload }) =>
        CurrentUser.use((userId) =>
          meals.resize(userId, params.id, params.itemId, payload.quantity, payload.unit),
        ).pipe(ok),
      )
      .handle('addItems', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.addItems(userId, params.id, payload)).pipe(created),
      )
      .handle('removeItem', ({ params }) =>
        CurrentUser.use((userId) => meals.removeItem(userId, params.id, params.itemId)).pipe(ok),
      )
      .handle('scale', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.rescale(userId, params.id, payload.size)).pipe(created),
      )
      .handle('cooking', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.confirmCooking(userId, params.id, payload.fat)).pipe(created),
      )
      .handle('eaten', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.setEatenShare(userId, params.id, payload.share)).pipe(created),
      )
      .handle('split', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.split(userId, params.id, payload.itemIds)).pipe(created),
      )
      .handle('correct', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.correct(userId, params.id, payload.text)).pipe(created),
      ),
  );
}
