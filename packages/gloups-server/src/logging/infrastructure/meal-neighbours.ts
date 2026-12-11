import { DateTime, Effect, Layer } from 'effect';
import { Quota } from '../../account/application/quota';
import { asUpstream } from '../../shared/domain/refusals';
import { PhotoStorage } from '../application/photo-storage';
import { MealAllowance, MealPhotos } from '../application/meal-neighbours';
import { MealUpstream } from '../domain/errors';

function upstream(cause: Error) {
  return MealUpstream.make({ cause: asUpstream(cause) });
}

export const mealAllowanceLayer = Layer.effect(
  MealAllowance,
  Effect.gen(function* () {
    const quota = yield* Quota;
    return MealAllowance.of({
      peek: (userId) =>
        DateTime.nowAsDate.pipe(
          Effect.flatMap((now) => quota.peek(userId, now)),
          Effect.mapError(upstream),
        ),
      consume: (userId, now) => quota.consume(userId, now).pipe(Effect.mapError(upstream)),
      release: (userId, now) => quota.release(userId, now),
    });
  }),
);

export const mealPhotosLayer = Layer.effect(
  MealPhotos,
  Effect.gen(function* () {
    const photos = yield* PhotoStorage;
    return MealPhotos.of({
      read: (key) =>
        photos.read(key).pipe(
          Effect.map((bytes) => ({ base64: Buffer.from(bytes).toString('base64'), mediaType: 'image/jpeg' as const })),
          Effect.catch(() => Effect.undefined),
        ),
      remove: (key) => photos.remove(key).pipe(Effect.orDie),
    });
  }),
);
