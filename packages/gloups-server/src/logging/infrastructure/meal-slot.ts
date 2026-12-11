import type { MealType } from '@gloups/contracts';
import { Array as Arr, Effect } from 'effect';
import type { Database } from '../../db/database';
import { clockAgrees, dayStartOf, LEARN_FROM, usualPlace } from '../domain/meal';

const DEFAULT_ZONE = 'Europe/Paris';

/** The person's clock, or the one the app stands in with before onboarding. */
export const zoneOf = Effect.fn('zoneOf')(function* (db: Database['Service'], userId: string) {
  const profile = yield* db.query.profile.findFirst({ where: { userId }, columns: { timeZone: true } });
  return profile?.timeZone ?? DEFAULT_ZONE;
});

/**
 * When a meal is noted late, the clock says nothing useful: a breakfast typed
 * in at noon was eaten this morning, and left at noon it reads after the lunch
 * it came before. This puts it where it belongs.
 *
 * Today's meal of the same moment wins, because the lines then land inside it
 * rather than beside it: that is what keeps a day to one breakfast. Otherwise
 * the clock is trusted whenever it agrees with the moment, and only a real
 * disagreement moves the meal, to the hour this person usually keeps for it or
 * to a sensible one. Only ever earlier: nothing gets moved into the future.
 */
export const placeInSlot = Effect.fn('placeInSlot')(function* (
  db: Database['Service'],
  userId: string,
  mealType: MealType,
  loggedAt: Date,
) {
  // A snack has no hour of its own: it happened when it was noted.
  if (mealType === 'snack') return loggedAt;

  const timeZone = yield* zoneOf(db, userId);
  const dayStart = dayStartOf(loggedAt, timeZone);
  const row = mealType as 'breakfast' | 'lunch' | 'dinner';

  const today = yield* db.query.meal.findFirst({
    where: { userId, status: 'analyzed', mealType: row, eatenAt: { gte: dayStart, lte: loggedAt } },
    orderBy: { eatenAt: 'asc' },
    columns: { eatenAt: true },
  });
  if (today !== undefined) return today.eatenAt;

  // The clock agrees with the moment, so it was eaten about now: a dinner
  // noted at half past eight was eaten at half past eight, not at the hour
  // dinners usually start.
  if (clockAgrees(mealType, loggedAt, timeZone)) return loggedAt;

  const before = yield* db.query.meal.findMany({
    where: { userId, status: 'analyzed', mealType: row, eatenAt: { lt: dayStart } },
    orderBy: { eatenAt: 'desc' },
    limit: LEARN_FROM,
    columns: { eatenAt: true },
  });

  return usualPlace(
    mealType,
    loggedAt,
    Arr.map(before, (meal) => meal.eatenAt),
    timeZone,
  );
});
