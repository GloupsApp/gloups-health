import { Effect, Layer } from 'effect';
import { Database } from '../../db/database';
import { NotFoundException } from '../../http/errors';
import type { MealsService } from '../../meals/meals.service';
import type { UserId } from '../../shared/domain/user-id';
import { MealJournal } from '../application/meal-journal';
import type { MealEntry } from '../domain/planned-meal';

/** Reaches the meals through their service until they have a context of their own. */
export function mealJournalLayer(meals: MealsService) {
  return Layer.effect(
    MealJournal,
    Effect.gen(function* () {
      const db = yield* Database;

      const find = (userId: UserId, mealId: string) =>
        meals.get(userId, mealId).pipe(
          Effect.catchIf(
            (error) => error instanceof NotFoundException,
            () => Effect.undefined,
          ),
          Effect.orDie,
        );

      const findSource = (userId: UserId, mealId: string) =>
        db.query.meal
          .findFirst({
            where: { id: mealId, userId },
            columns: { title: true, totalKcal: true, proteinG: true, carbG: true, fatG: true, fiberG: true },
          })
          .pipe(Effect.orDie);

      const record = (userId: UserId, entry: MealEntry, now: Date) =>
        meals.create(userId, entry, now).pipe(
          Effect.map(({ meal }) => meal),
          Effect.orDie,
        );

      return MealJournal.of({ find, findSource, record });
    }),
  );
}
