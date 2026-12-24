import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, Random, String as Str } from 'effect';

import { inspiration } from '../../src/plans/variety.ts';

const drawnWith = (seed: string) => inspiration.pipe(Random.withSeed(seed), Effect.runSync);

describe('inspiration', () => {
  it('draws the same direction from the same seed', () => {
    expect(drawnWith('a')).toBe(drawnWith('a'));
  });

  it.each([
    ['a', 'Piste pour cette fois: la cuisine marocaine.'],
    ['c', 'Piste pour cette fois: poisson blanc.'],
  ])('writes each form in the words of today', (seed, expected) => {
    expect(drawnWith(seed)).toBe(expected);
  });

  it('points at a cuisine or an ingredient, and varies', () => {
    const drawn = [...new Set(Arr.makeBy(200, (seed) => drawnWith(String(seed))))];
    const cuisines = Arr.filter(drawn, Str.startsWith('Piste pour cette fois: la cuisine '));
    const ingredients = Arr.filter(drawn, (line) => !cuisines.includes(line));
    expect(cuisines.length).toBeGreaterThan(5);
    expect(ingredients.length).toBeGreaterThan(5);
    for (const line of drawn) expect(line).toMatch(/^Piste pour cette fois: .+\.$/);
  });
});
