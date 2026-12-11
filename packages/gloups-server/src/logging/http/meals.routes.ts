import { safeParse } from '@gloups/contracts';
import { DateTime, Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../../http/api';
import { sendBinary } from '../../http/binary';
import { BadRequest, NotFound } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { RequestLanguage } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import { Meals } from '../application/meals';
import { PhotoStorage } from '../application/photo-storage';
import { THUMBNAIL_WIDTHS } from '../domain/photo';
import { refuseMeal } from './failures';
import { RepeatBody } from './meals.api';

export const mealsRoutes = HttpApiBuilder.group(
  GloupsApi,
  'meals',
  Effect.fnUntraced(function* (handlers) {
    const meals = yield* Meals;
    const photos = yield* PhotoStorage;

    const send = Effect.fn('sendMealPhoto')(function* (
      userId: UserId,
      mealId: string,
      photoId: string | undefined,
      width: string | undefined,
    ) {
      if (width !== undefined && !THUMBNAIL_WIDTHS.includes(width)) {
        return yield* BadRequest.make({ message: 'invalid_width' });
      }
      const key = yield* meals.photoKey(userId, mealId, photoId).pipe(Effect.catch(refuseMeal));
      if (key === null) return yield* NotFound.make({ message: 'no_photo' });

      const source = yield* photos.open(key, width).pipe(
        Effect.catchTags({
          PhotoMissing: () => Effect.fail(NotFound.make({ message: 'photo_missing' })),
          PhotoStorageError: Effect.die,
        }),
      );

      return yield* sendBinary(
        source,
        {
          'content-type': 'image/jpeg',
          'cache-control':
            width === undefined ? 'private, max-age=86400' : 'private, max-age=31536000, immutable',
        },
        'photo_missing',
      );
    });

    return (
      handlers
        .handle('frequent', ({ query }) => CurrentUser.use((userId) => meals.frequent(userId, query.mealType)))
        .handle('create', ({ payload }) =>
          CurrentUser.use((userId) =>
            Effect.flatMap(DateTime.nowAsDate, (now) => meals.create(userId, payload, now)),
          ),
        )
        .handle('repeat', ({ params, payload }) =>
          CurrentUser.use((userId) => {
            const body = safeParse(RepeatBody, payload);
            const { requestId, mealType } = body.success ? body.data : {};
            return DateTime.nowAsDate.pipe(
              Effect.flatMap((now) => meals.repeat(userId, params.id, now, requestId, mealType)),
              Effect.catch(refuseMeal),
            );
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
        .handle('get', ({ params }) =>
          CurrentUser.use((userId) => meals.get(userId, params.id).pipe(Effect.catch(refuseMeal))),
        )
        .handle('update', ({ params, payload }) =>
          CurrentUser.use((userId) =>
            meals.update(userId, params.id, payload).pipe(Effect.catch(refuseMeal)),
          ),
        )
        .handle('remove', ({ params }) =>
          CurrentUser.use((userId) => meals.remove(userId, params.id).pipe(Effect.catch(refuseMeal))).pipe(
            Effect.asVoid,
          ),
        )
        .handle('swap', ({ params, payload }) =>
          CurrentUser.use((userId) =>
            meals.swapItem(userId, params.id, params.itemId, payload.name).pipe(Effect.catch(refuseMeal)),
          ),
        )
        .handle('confirm', ({ params }) =>
          CurrentUser.use((userId) =>
            meals.confirmItem(userId, params.id, params.itemId).pipe(Effect.catch(refuseMeal)),
          ),
        )
        .handle('resize', ({ params, payload }) =>
          CurrentUser.use((userId) =>
            meals
              .resize(userId, params.id, params.itemId, payload.quantity, payload.unit)
              .pipe(Effect.catch(refuseMeal)),
          ),
        )
        .handle('addItems', ({ params, payload }) =>
          CurrentUser.use((userId) =>
            RequestLanguage.use((language) =>
              meals.addItems(userId, params.id, payload, language).pipe(Effect.catch(refuseMeal)),
            ),
          ),
        )
        .handle('removeItem', ({ params }) =>
          CurrentUser.use((userId) =>
            meals.removeItem(userId, params.id, params.itemId).pipe(Effect.catch(refuseMeal)),
          ),
        )
        .handle('scale', ({ params, payload }) =>
          CurrentUser.use((userId) =>
            meals.rescale(userId, params.id, payload.size).pipe(Effect.catch(refuseMeal)),
          ),
        )
        .handle('cooking', ({ params, payload }) =>
          CurrentUser.use((userId) =>
            meals.confirmCooking(userId, params.id, payload.fat).pipe(Effect.catch(refuseMeal)),
          ),
        )
        .handle('eaten', ({ params, payload }) =>
          CurrentUser.use((userId) =>
            meals.setEatenShare(userId, params.id, payload.share).pipe(Effect.catch(refuseMeal)),
          ),
        )
        .handle('split', ({ params, payload }) =>
          CurrentUser.use((userId) =>
            meals.split(userId, params.id, payload.itemIds).pipe(Effect.catch(refuseMeal)),
          ),
        )
        .handle('correct', ({ params, payload }) =>
          CurrentUser.use((userId) =>
            RequestLanguage.use((language) =>
              meals.correct(userId, params.id, payload.text, language).pipe(Effect.catch(refuseMeal)),
            ),
          ),
        )
    );
  }),
);
