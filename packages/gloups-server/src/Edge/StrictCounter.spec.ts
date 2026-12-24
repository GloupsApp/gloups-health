import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect } from 'effect';
import { TestClock } from 'effect/testing';
import { makeMinute } from './StrictCounter.ts';

describe('a minute of calls', () => {
  it('lets the limit through and no more, however long the refused go on asking, then starts again', () =>
    Effect.gen(function* () {
      const take = yield* makeMinute;
      const tries = Effect.forEach(Arr.makeBy(4, () => 3), take, { concurrency: 'unbounded' });
      const first = yield* tries;
      expect(first).toEqual([true, true, true, false]);
      yield* TestClock.adjust('59 seconds');
      const still = yield* take(3);
      expect(still).toBe(false);
      yield* TestClock.adjust('1 second');
      const again = yield* tries;
      expect(again).toEqual([true, true, true, false]);
    }).pipe(Effect.provide(TestClock.layer()), Effect.runPromise));
});
