import { randomBytes } from 'node:crypto';
import { rename, rm, stat } from 'node:fs/promises';
import { safeParse } from '@gloups/contracts';
import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import sharp from 'sharp';
import { GloupsApi } from '../../http/api';
import { BadRequest, NotFound } from '../../http/errors';
import { streamFile } from '../../http/files';
import { CurrentUser } from '../../http/middleware';
import type { UserId } from '../../shared/domain/user-id';
import type { Meals } from '../application/meals';
import type { PhotoStorageService } from '../infrastructure/analysis/photo-storage.service';
import { THUMBNAIL_WIDTHS } from '../infrastructure/analysis/photo-storage.service';
import { refuseMeal } from './failures';
import { RepeatBody } from './meals.api';

export function mealsRoutes(meals: Meals['Service'], photos: PhotoStorageService) {
  const send = Effect.fn('sendMealPhoto')(function* (
    userId: UserId,
    mealId: string,
    photoId: string | undefined,
    width: string | undefined,
  ) {
    if (width !== undefined && !THUMBNAIL_WIDTHS.includes(width)) {
      return yield* new BadRequest({ message: 'invalid_width' });
    }
    const key = yield* meals.photoKey(userId, mealId, photoId).pipe(Effect.catch(refuseMeal));
    if (key === null) return yield* new NotFound({ message: 'no_photo' });

    const original = photos.pathFor(key);
    const path = width === undefined ? original : `${original}.w${width}.jpg`;
    const exists = yield* Effect.tryPromise(() => stat(path)).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );
    if (!exists) {
      if (path === original) return yield* new NotFound({ message: 'photo_missing' });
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
        catch: () => new NotFound({ message: 'photo_missing' }),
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
      .handle('frequent', () => CurrentUser.use((userId) => meals.frequent(userId)))
      .handle('create', ({ payload }) => CurrentUser.use((userId) => meals.create(userId, payload, new Date())))
      .handle('repeat', ({ params, payload }) =>
        CurrentUser.use((userId) => {
          const body = safeParse(RepeatBody, payload);
          const { requestId, mealType } = body.success ? body.data : {};
          return meals.repeat(userId, params.id, new Date(), requestId, mealType).pipe(Effect.catch(refuseMeal));
        }),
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
      .handle('get', ({ params }) => CurrentUser.use((userId) => meals.get(userId, params.id).pipe(Effect.catch(refuseMeal))))
      .handle('update', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.update(userId, params.id, payload).pipe(Effect.catch(refuseMeal))),
      )
      .handle('remove', ({ params }) =>
        CurrentUser.use((userId) => meals.remove(userId, params.id).pipe(Effect.catch(refuseMeal))).pipe(Effect.asVoid),
      )
      .handle('swap', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.swapItem(userId, params.id, params.itemId, payload.name).pipe(Effect.catch(refuseMeal))),
      )
      .handle('confirm', ({ params }) =>
        CurrentUser.use((userId) => meals.confirmItem(userId, params.id, params.itemId).pipe(Effect.catch(refuseMeal))),
      )
      .handle('resize', ({ params, payload }) =>
        CurrentUser.use((userId) =>
          meals.resize(userId, params.id, params.itemId, payload.quantity, payload.unit).pipe(Effect.catch(refuseMeal)),
        ),
      )
      .handle('addItems', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.addItems(userId, params.id, payload).pipe(Effect.catch(refuseMeal))),
      )
      .handle('removeItem', ({ params }) =>
        CurrentUser.use((userId) => meals.removeItem(userId, params.id, params.itemId).pipe(Effect.catch(refuseMeal))),
      )
      .handle('scale', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.rescale(userId, params.id, payload.size).pipe(Effect.catch(refuseMeal))),
      )
      .handle('cooking', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.confirmCooking(userId, params.id, payload.fat).pipe(Effect.catch(refuseMeal))),
      )
      .handle('eaten', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.setEatenShare(userId, params.id, payload.share).pipe(Effect.catch(refuseMeal))),
      )
      .handle('split', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.split(userId, params.id, payload.itemIds).pipe(Effect.catch(refuseMeal))),
      )
      .handle('correct', ({ params, payload }) =>
        CurrentUser.use((userId) => meals.correct(userId, params.id, payload.text).pipe(Effect.catch(refuseMeal))),
      ),
  );
}
