import { dayKey, type MealType } from '@gloups/contracts';
import { Effect, Layer } from 'effect';
import { recentTitles } from '../../ai/variety';
import type { Days } from '../../logging/application/days';
import { Database } from '../../db/database';
import { readKitchen } from '../../account/infrastructure/kitchen-reader';
import type { UserId } from '../../shared/domain/user-id';
import { CookingContext } from '../application/cooking-context';

/** Reads the day and the kitchen through their services until they have contexts of their own. */
export function cookingContextLayer(days: Days['Service']) {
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

      const readDays = (userId: UserId, dates: readonly string[], now: Date) =>
        Effect.all(
          [
            Effect.forEach(dates, (date) => days.getDay(userId, date, now), { concurrency: 'unbounded' }),
            db.query.profile.findFirst({
              where: { userId },
              columns: { skippedMoments: true, timeZone: true },
            }),
            readKitchen(db, userId),
            recentTitles(db, userId, now),
          ],
          { concurrency: 'unbounded' },
        ).pipe(
          Effect.map(([summaries, profile, kitchen, recent]) => ({
            kitchen,
            skipped: profile?.skippedMoments?.map((one) => one.toLowerCase() as MealType) ?? [],
            timeZone: profile?.timeZone ?? 'Europe/Paris',
            summaries,
            recentTitles: recent,
          })),
          Effect.orDie,
        );

      return CookingContext.of({ read, readDays });
    }),
  );
}
