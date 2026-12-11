import { USUAL_WINDOW_DAYS } from '@gloups/contracts';
import { DateTime, Effect, Layer } from 'effect';
import { Database } from '../../db/database';
import type { UserId } from '../../shared/domain/user-id';
import { ProgressRecords } from '../application/progress-records';
import { dateAt } from '../../shared/domain/wall-clock';

const DAY_MS = 86_400_000;

function startOfDay(date: Date): number {
  return DateTime.fromDateUnsafe(date).pipe(DateTime.removeTime, DateTime.toEpochMillis);
}

export const progressRecordsLayer = Layer.effect(
  ProgressRecords,
  Effect.gen(function* () {
    const db = yield* Database;

    const read = (userId: UserId, lookbackDays: number, now: Date) => {
      const from = dateAt(startOfDay(now) - (lookbackDays + 1) * DAY_MS);
      return Effect.all(
        [
          db.query.profile.findFirst({
            where: { userId },
            with: { user: { columns: { budgetAdjustKcal: true, reviewAfter: true, createdAt: true } } },
          }),
          db.query.meal.findMany({
            where: { userId, eatenAt: { gte: from }, status: 'analyzed' },
            columns: {
              eatenAt: true,
              mealType: true,
              totalKcal: true,
              proteinG: true,
              carbG: true,
              fatG: true,
              fiberG: true,
            },
          }),
          // The fortnight before the first day too, for its usual day.
          db.query.activityDay.findMany({
            where: { userId, date: { gte: dateAt(from.getTime() - USUAL_WINDOW_DAYS * DAY_MS) } },
          }),
          // The whole history: the trend and each day's body read readings from before the install too.
          db.query.weightEntry.findMany({
            where: { userId },
            orderBy: { measuredAt: 'asc' },
            columns: { measuredAt: true, kg: true },
          }),
          db.query.hungerDay.findMany({
            where: { userId, date: { gte: from } },
            orderBy: { date: 'asc' },
            columns: { date: true, level: true },
          }),
          db.query.budgetAdjustment.findMany({
            where: { userId },
            columns: { createdAt: true, deltaKcal: true, undoneAt: true },
          }),
          db.query.fastedMoment.findMany({
            where: { userId, date: { gte: from } },
            columns: { date: true, mealType: true },
          }),
          db.query.portionFix.findMany({
            where: { userId, realQuantity: { gt: 0 } },
            orderBy: { createdAt: 'desc' },
            limit: 60,
            columns: { saidQuantity: true, realQuantity: true },
          }),
        ],
        { concurrency: 'unbounded' },
      ).pipe(
        Effect.map(([profile, meals, activity, weights, evenings, adjustments, fasts, portionFixes]) => ({
          profile: profile ?? undefined,
          meals,
          activity,
          weights,
          evenings,
          adjustments,
          fasts,
          portionFixes,
        })),
        Effect.orDie,
      );
    };

    return ProgressRecords.of({ read });
  }),
);
