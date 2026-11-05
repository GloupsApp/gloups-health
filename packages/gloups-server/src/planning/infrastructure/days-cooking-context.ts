import { dayKey, type MealType } from '@mioum/contracts';
import { Effect, Layer } from 'effect';
import { recentTitles } from '../../ai/variety';
import type { DaysService } from '../../days/days.service';
import { Database } from '../../db/database';
import { readKitchen } from '../../profile/kitchen';
import type { UserId } from '../../shared/domain/user-id';
import { CookingContext } from '../application/cooking-context';

/** Reads the day and the kitchen through their services until they have contexts of their own. */
export function cookingContextLayer(days: DaysService) {
  return Layer.effect(
    CookingContext,
    Effect.gen(function* () {
      const db = yield* Database;

      const read = (userId: UserId, now: Date) =>
        Effect.gen(function* () {
          const [kitchen, profile] = yield* Effect.all(
            [
              readKitchen(db, userId),
              db.query.profile.findFirst({
                where: { userId },
                columns: { timeZone: true, skippedMoments: true },
              }),
            ],
            { concurrency: 'unbounded' },
          );
          const skipped = (profile?.skippedMoments ?? []).map((one) => one.toLowerCase() as MealType);
          const today = dayKey(now, profile?.timeZone ?? 'Europe/Paris');
          const summary = yield* days.getDay(userId, today, now);
          return {
            kitchen,
            skipped,
            budget: {
              baseBudgetKcal: summary.baseBudgetKcal,
              proteinG: summary.protein.targetG,
              carbG: summary.carb.targetG,
              fatG: summary.fat.targetG,
              fiberG: summary.fiber.targetG,
            },
            recentTitles: yield* recentTitles(db, userId, now),
          };
        }).pipe(Effect.orDie);

      return CookingContext.of({ read });
    }),
  );
}
