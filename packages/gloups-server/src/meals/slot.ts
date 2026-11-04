import { Effect } from 'effect';
import { mealTypeForHour, type MealType } from '@mioum/contracts';
import type { Database } from '../db/database';

/** Where a named meal lands when nothing is known about this person's hours. */
const DEFAULT_MINUTES: Record<string, number> = {
  breakfast: 8 * 60 + 30,
  lunch: 12 * 60 + 30,
  dinner: 19 * 60 + 30,
};

/** How far back to look for the hour this person keeps for a given meal. */
const LEARN_FROM = 30;

function atMinutes(day: Date, minutes: number): Date {
  const placed = new Date(day);
  placed.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return placed;
}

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
export async function placeInSlot(
  db: Database,
  userId: string,
  mealType: MealType,
  loggedAt: Date,
): Promise<Date> {
  // A snack has no hour of its own: it happened when it was noted.
  if (mealType === 'snack') return loggedAt;

  const dayStart = atMinutes(loggedAt, 0);
  const row = mealType.toUpperCase() as 'BREAKFAST' | 'LUNCH' | 'DINNER';

  const today = await Effect.runPromise(
    Effect.map(
      db.query.meal.findFirst({
        where: { userId, status: 'ANALYZED', mealType: row, eatenAt: { gte: dayStart, lte: loggedAt } },
        orderBy: { eatenAt: 'asc' },
        columns: { eatenAt: true },
      }),
      (row) => row ?? null,
    ),
  );
  if (today !== null) return today.eatenAt;

  // The clock agrees with the moment, so it was eaten about now: a dinner
  // noted at half past eight was eaten at half past eight, not at the hour
  // dinners usually start.
  if (mealTypeForHour(loggedAt.getHours()) === mealType) return loggedAt;

  const before = await Effect.runPromise(
    db.query.meal.findMany({
      where: { userId, status: 'ANALYZED', mealType: row, eatenAt: { lt: dayStart } },
      orderBy: { eatenAt: 'desc' },
      limit: LEARN_FROM,
      columns: { eatenAt: true },
    }),
  );

  const minutes =
    before.length >= 3
      ? median(before.map((meal) => meal.eatenAt.getHours() * 60 + meal.eatenAt.getMinutes()))
      : DEFAULT_MINUTES[mealType];

  const placed = atMinutes(loggedAt, minutes);
  return placed < loggedAt ? placed : loggedAt;
}

function median(values: number[]): number {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
