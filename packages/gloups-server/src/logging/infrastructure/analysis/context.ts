import { Array as Arr, Effect } from 'effect';
import type { Database } from '../../../db/database';
import { describeHabits, frequentHabits, matchingHabits } from '../../domain/habits';
import { describePortions, learnedPortions } from '../../domain/portions';
import { zoneOf } from '../meal-slot';

/** Enough to cover a season of routine without dragging the whole journal in. */
const LOOKBACK_MEALS = 120;
const RECENT_CORRECTIONS = 5;
/** Enough fixes to see a pattern without dragging in a habit long abandoned. */
const LOOKBACK_FIXES = 60;

/** Everything personal that reaches the prompt, and so the cache key. */
export interface PersonalContext {
  corrections: string[];
  habits: string;
  /** The portions this person keeps putting right, in their own numbers. */
  portions: string;
  /** The person's clock. */
  timeZone: string;
}

/**
 * The lines this person has already accepted, and what they have told the
 * model it got wrong. Given a sentence, the habits are the ones its words
 * point at; given a photo, they are simply the plates that come back most
 * often, since nothing has been named yet.
 */
export const personalContext = Effect.fn('personalContext')(function* (
  db: Database['Service'],
  userId: string,
  text?: string,
) {
  const [corrections, meals, fixes, timeZone] = yield* Effect.all(
    [
      db.query.correction.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        limit: RECENT_CORRECTIONS,
        columns: { text: true },
      }),

      db.query.meal.findMany({
        where: { userId, status: 'analyzed' },
        orderBy: { eatenAt: 'desc' },
        limit: LOOKBACK_MEALS,
        columns: { title: true },
        with: {
          items: {
            orderBy: { position: 'asc' },
            columns: {
              name: true,
              quantity: true,
              unit: true,
              kcal: true,
              proteinG: true,
              carbG: true,
              fatG: true,
              fiberG: true,
            },
          },
        },
      }),

      db.query.portionFix.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        limit: LOOKBACK_FIXES,
        columns: { name: true, unit: true, saidQuantity: true, realQuantity: true },
      }),

      zoneOf(db, userId),
    ],
    { concurrency: 'unbounded' },
  );

  return {
    timeZone,
    portions: describePortions(learnedPortions(fixes)),
    corrections: Arr.map(corrections, (correction) => correction.text),
    habits: describeHabits(text === undefined ? frequentHabits(meals) : matchingHabits(meals, text)),
  };
});
