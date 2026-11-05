import { Effect, Layer } from 'effect';
import { Database } from '../../db/database';
import { readKitchen } from '../../account/infrastructure/kitchen-reader';
import type { UserId } from '../../shared/domain/user-id';
import { Pantry } from '../application/pantry';

/** Reads the kitchen through the profile until it has a context of its own. */
export const pantryLayer = Layer.effect(
  Pantry,
  Effect.gen(function* () {
    const db = yield* Database;
    const read = (userId: UserId) =>
      readKitchen(db, userId).pipe(
        Effect.map((kitchen) => kitchen.pantry),
        Effect.orDie,
      );
    return Pantry.of({ read });
  }),
);
