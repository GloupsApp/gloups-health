import { Effect, Layer } from 'effect';
import { PhotoStorage } from '../../logging/application/photo-storage';
import { toDomainMeal } from '../../logging/domain/meal';
import { alreadyLogged, isDuplicateSend, twinMeal } from '../../logging/infrastructure/analysis/persist';
import { Database } from '../../db/database';
import { insertMeal } from '../../logging/infrastructure/meal-records';
import { zoneOf } from '../../logging/infrastructure/meal-slot';
import type { UserId } from '../../shared/domain/user-id';
import { ProductJournal, type LoggedProduct } from '../application/product-journal';
import { CatalogImages } from '../application/catalog-images';

/** Reaches the journal directly until it has a context of its own. */
export const productJournalLayer = Layer.effect(
  ProductJournal,
  Effect.gen(function* () {
    const photos = yield* PhotoStorage;
    const images = yield* CatalogImages;
    const db = yield* Database;

    const log = ({ userId, requestId, eatenAt, meal, photoKey }: LoggedProduct) =>
      db
        .transaction((tx) =>
          insertMeal(
            tx,
            {
              userId,
              requestId: requestId ?? null,
              eatenAt,
              mealType: meal.mealType as 'breakfast' | 'lunch' | 'dinner' | 'snack',
              source: 'barcode',
              status: 'analyzed',
              title: meal.title,
              totalKcal: meal.totalKcal,
              kcalLow: meal.totalKcal,
              kcalHigh: meal.totalKcal,
              proteinG: meal.proteinG,
              carbG: meal.carbG,
              fatG: meal.fatG,
              fiberG: meal.fiberG,
            },
            // A barcode is not a guess: there is nothing else this could be.
            [{ ...meal.line, alternatives: [], confidence: 1, position: 0 }],
            photoKey === undefined ? undefined : { key: photoKey, position: 0 },
          ),
        )
        .pipe(
          Effect.map(toDomainMeal),
          // A twin send logged the product first: its meal is the answer, and this packaging copy goes.
          Effect.catchIf(isDuplicateSend, () =>
            twinMeal(db, userId, requestId).pipe(
              Effect.tap(() => (photoKey === undefined ? Effect.void : photos.remove(photoKey).pipe(Effect.ignore))),
            ),
          ),
          Effect.orDie,
        );

    return ProductJournal.of({
      alreadyLogged: (userId: UserId, requestId: string | undefined) =>
        alreadyLogged(db, userId, requestId).pipe(Effect.orDie),
      timeZone: (userId: UserId) => zoneOf(db, userId).pipe(Effect.orDie),
      /**
       * Taken from the copy we already hold: fetching it from Open Food Facts
       * took fourteen seconds and the meal was often saved without it.
       */
      storePackaging: (userId: UserId, barcode: string) =>
        images.bytes(barcode).pipe(
          Effect.flatMap((bytes) => (bytes === null ? Effect.undefined : photos.save(userId, bytes, 'jpg'))),
          Effect.catch(() => Effect.undefined),
        ),
      log,
    });
  }),
);
