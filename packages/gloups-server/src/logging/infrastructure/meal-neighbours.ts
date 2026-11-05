import { Effect, Layer } from 'effect';
import { HouseFullException, type QuotaService } from '../../account/http/quota';
import type { PhotoStorageService } from './analysis/photo-storage.service';
import { MealAllowance, MealPhotos } from '../application/meal-neighbours';
import { MealUpstream } from '../domain/errors';

function upstream(cause: Error) {
  return new MealUpstream({ cause, busy: cause instanceof HouseFullException });
}

export function mealAllowanceLayer(quota: QuotaService) {
  return Layer.succeed(
    MealAllowance,
    MealAllowance.of({
      peek: (userId) => quota.peek(userId).pipe(Effect.mapError(upstream)),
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
