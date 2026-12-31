import { RuntimeContext } from 'alchemy';
import { describe, expect, it } from 'bun:test';
import { Array as Arr, Clock, Effect } from 'effect';
import { TestClock } from 'effect/testing';
import { type CounterStorage, makeCounter } from './StrictCounter.ts';

/** What Cloudflare keeps of an object, whatever becomes of the object itself. */
function disk() {
  const kept: { minute?: ReturnType<CounterStorage['kv']['get']>; alarm?: number | Date } = {};
  const storage: CounterStorage = {
    kv: {
      get: () => kept.minute,
      put: (_, minute) => {
        kept.minute = minute;
      },
    },
    setAlarm: (at) =>
      Effect.sync(() => {
        kept.alarm = at;
      }),
    deleteAll: () =>
      Effect.sync(() => {
        delete kept.minute;
        delete kept.alarm;
      }),
  };
  return { storage, kept };
}

const run = <A, E>(test: Effect.Effect<A, E>) =>
  test.pipe(Effect.provide(TestClock.layer()), Effect.runPromise);

describe('a counter of calls', () => {
  it('lets the limit through and no more for a minute, though Cloudflare drops the object after 10 idle seconds', () =>
    Effect.gen(function* () {
      const { storage } = disk();
      // Each batch of four asks an object just made, as after a drop.
      const tries = Effect.suspend(() => {
        const { take } = makeCounter(storage);
        return Effect.forEach(Arr.makeBy(4, () => 3), take, { concurrency: 'unbounded' });
      }).pipe(Effect.provide(RuntimeContext.phantom));

      const first = yield* tries;
      expect(first).toEqual([true, true, true, false]);
      for (const pause of ['12 seconds', '12 seconds', '35 seconds'] as const) {
        yield* TestClock.adjust(pause);
        const still = yield* tries;
        expect(still).toEqual([false, false, false, false]);
      }
      yield* TestClock.adjust('1 second');
      const again = yield* tries;
      expect(again).toEqual([true, true, true, false]);
    }).pipe(run));

  it('erases a minute that is over, and only that', () =>
    Effect.gen(function* () {
      const { storage, kept } = disk();
      const { take, alarm } = makeCounter(storage);
      const start = yield* Clock.currentTimeMillis;
      yield* take(3);
      expect(kept.alarm).toBe(start + 60_000);

      // As when the alarm of the minute before comes late.
      yield* TestClock.adjust('30 seconds');
      yield* alarm();
      expect(kept).toEqual({ minute: { calls: 1, endsAt: start + 60_000 }, alarm: start + 60_000 });

      yield* TestClock.adjust('30 seconds');
      yield* alarm();
      expect(kept).toEqual({});
    }).pipe(Effect.provide(RuntimeContext.phantom), run));
});
