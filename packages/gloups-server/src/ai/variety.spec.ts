import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, Random, String as Str } from 'effect';
import { inspiration } from './variety';

const drawnWith = (seed: string) => Effect.runSync(inspiration.pipe(Random.withSeed(seed)));

describe('inspiration', () => {
  it('draws the same direction from the same seed', () => {
    expect(drawnWith('a')).toBe(drawnWith('a'));
  });

  it('points at a cuisine or an ingredient, and varies', () => {
    const drawn = new Set(Array.from({ length: 200 }, (_, seed) => drawnWith(String(seed))));

    expect(drawn.size).toBeGreaterThan(10);
    expect(Arr.some([...drawn], Str.includes('la cuisine'))).toBe(true);
    expect(Arr.some([...drawn], (line) => !Str.includes(line, 'la cuisine'))).toBe(true);
    for (const line of drawn) expect(line).toMatch(/^Piste pour cette fois: .+\.$/);
  });
});
