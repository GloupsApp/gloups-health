import { Effect } from 'effect';
import type { Database } from '../db/database';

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
];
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
];

/** The dishes eaten or planned lately, the latest first: what not to serve again. */
export async function recentTitles(db: Database, userId: string, now: Date): Promise<string[]> {
  const since = new Date(now.getTime() - RECENT_DAYS * DAY_MS);
  const [eaten, planned] = await Promise.all([
    Effect.runPromise(
      db.query.meal.findMany({
        where: { userId, status: 'ANALYZED', eatenAt: { gte: since } },
        orderBy: { eatenAt: 'desc' },
        limit: 40,
        columns: { title: true },
      }),
    ),
    Effect.runPromise(
      db.query.plannedMeal.findMany({
        where: { userId, date: { gte: since, lte: new Date(now.getTime() + AHEAD_DAYS * DAY_MS) } },
        orderBy: { createdAt: 'desc' },
        limit: 40,
        columns: { title: true },
      }),
    ),
  ]);
  return [...new Set([...planned, ...eaten].map((row) => row.title))].slice(0, MAX_TITLES);
}

/**
 * One direction drawn at random, a cuisine or an ingredient: left alone, the
 * model lands on the same plate every time it is asked.
 */
export function inspiration(): string {
  const cuisine = Math.random() < 0.5;
  const list = cuisine ? CUISINES : BASES;
  const pick = list[Math.floor(Math.random() * list.length)];
  return cuisine ? `Piste pour cette fois: la cuisine ${pick}.` : `Piste pour cette fois: ${pick}.`;
}
