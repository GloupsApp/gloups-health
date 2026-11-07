import { describe, expect, it } from 'bun:test';
import { Effect, Random } from 'effect';
import { inspiration } from './variety';

const drawnWith = (seed: string) => Effect.runSync(inspiration.pipe(Random.withSeed(seed)));

describe('inspiration', () => {
  it('draws the same direction from the same seed', () => {
    expect(drawnWith('a')).toBe(drawnWith('a'));
  });

  it('points at a cuisine or an ingredient, and varies', () => {
    const drawn = new Set(Array.from({ length: 200 }, (_, seed) => drawnWith(String(seed))));

    expect(drawn.size).toBeGreaterThan(10);
    expect([...drawn].some((line) => line.includes('la cuisine'))).toBe(true);
    expect([...drawn].some((line) => !line.includes('la cuisine'))).toBe(true);
    for (const line of drawn) expect(line).toMatch(/^Piste pour cette fois: .+\.$/);
  });
});
