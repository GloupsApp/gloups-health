import { Effect, Layer } from 'effect';
import type { Quota } from '../../account/application/quota';
import { asUpstream } from '../../shared/domain/refusals';
import type { PhotoStorageService } from './analysis/photo-storage.service';
import { MealAllowance, MealPhotos } from '../application/meal-neighbours';
import { MealUpstream } from '../domain/errors';

function upstream(cause: Error) {
  return new MealUpstream({ cause: asUpstream(cause) });
}

export function mealAllowanceLayer(quota: Quota['Service']) {
  return Layer.succeed(
    MealAllowance,
    MealAllowance.of({
      peek: (userId) => quota.peek(userId, new Date()).pipe(Effect.mapError(upstream)),
      consume: (userId, now) => quota.consume(userId, now).pipe(Effect.mapError(upstream)),
      release: (userId, now) => quota.release(userId, now),
    }),
  );
}

export function mealPhotosLayer(photos: PhotoStorageService) {
  return Layer.succeed(
    MealPhotos,
    MealPhotos.of({
      read: (key) =>
        photos.read(key).pipe(
          Effect.map((bytes) => ({ base64: bytes.toString('base64'), mediaType: 'image/jpeg' as const })),
          Effect.catch(() => Effect.undefined),
        ),
      remove: (key) => photos.remove(key).pipe(Effect.orDie),
    }),
  );
}
