import * as Effect from 'effect/Effect';
import * as Random from 'effect/Random';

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

/**
 * One direction drawn at random, a cuisine or an ingredient: left alone, the
 * model lands on the same plate every time it is asked.
 */
export const inspiration = Effect.gen(function* () {
  const cuisine = yield* Random.nextBoolean;
  const pick = yield* Random.choice(cuisine ? CUISINES : BASES);
  return cuisine ? `Piste pour cette fois: la cuisine ${pick}.` : `Piste pour cette fois: ${pick}.`;
});
