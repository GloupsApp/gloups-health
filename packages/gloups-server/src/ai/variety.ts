import { Array as Arr, Effect, Random } from 'effect';
import type { Database } from '../db/database';
import { dateAt } from '../shared/domain/wall-clock';

const DAY_MS = 86_400_000;
const RECENT_DAYS = 14;
const AHEAD_DAYS = 7;
/** Enough to steer away from a rut, short enough to stay a list and not a menu. */
const MAX_TITLES = 25;

const CUISINES = [
  'provençale',
  'italienne',
  'espagnole',
  'mexicaine',
  'indienne',
  'marocaine',
  'grecque',
  'libanaise',
  'thaïe',
  'du Sud-Ouest',
  'alsacienne',
  'bretonne',
  'lyonnaise',
  'basque',
] as const;
const BASES = [
  'œufs',
  'poisson blanc',
  'saumon',
  'crevettes',
  'poulet',
  'dinde',
  'porc',
  'bœuf',
  'lentilles',
  'pois chiches',
  'jambon',
  'thon',
] as const;

/** The dishes eaten or planned lately, the latest first: what not to serve again. */
export const recentTitles = Effect.fnUntraced(function* (db: Database['Service'], userId: string, now: Date) {
  const since = dateAt(now.getTime() - RECENT_DAYS * DAY_MS);
  const [eaten, planned] = yield* Effect.all(
    [
      db.query.meal.findMany({
        where: { userId, status: 'analyzed', eatenAt: { gte: since } },
        orderBy: { eatenAt: 'desc' },
        limit: 40,
        columns: { title: true },
      }),
      db.query.plannedMeal.findMany({
        where: { userId, date: { gte: since, lte: dateAt(now.getTime() + AHEAD_DAYS * DAY_MS) } },
        orderBy: { createdAt: 'desc' },
        limit: 40,
        columns: { title: true },
      }),
    ],
    { concurrency: 'unbounded' },
  );
  return [...new Set(Arr.map([...planned, ...eaten], (row) => row.title))].slice(0, MAX_TITLES);
});

/**
 * One direction drawn at random, a cuisine or an ingredient: left alone, the
 * model lands on the same plate every time it is asked.
 */
export const inspiration = Effect.gen(function* () {
  const cuisine = yield* Random.nextBoolean;
  const pick = yield* Random.choice(cuisine ? CUISINES : BASES);
  return cuisine ? `Piste pour cette fois: la cuisine ${pick}.` : `Piste pour cette fois: ${pick}.`;
});
