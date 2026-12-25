import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import { identity } from 'effect/Function';
import * as Option from 'effect/Option';
import * as TestClock from 'effect/testing/TestClock';
import { TestHost } from 'effect/ui/testing';
import { vi } from 'vitest';

/*
 * What other threads work out, each as the wait for it. On a busy machine that
 * takes longer than any number of turns, and than any time a test would wait.
 */
const away = new Set<Effect.Effect<unknown>>();

/** The engine names what it does after a digest, which another thread works out. */
const digest = crypto.subtle.digest.bind(crypto.subtle);
vi.spyOn(crypto.subtle, 'digest').mockImplementation((algorithm, data) => {
  const asked = digest(algorithm, data).finally(() => away.delete(wait));
  const wait = Effect.promise(() => asked);
  away.add(wait);
  return asked;
});

/** Work of another thread, such as on a file: no turn passes until it is done. */
export const elsewhere = <A, E, R>(work: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  Effect.suspend(() => {
    const over = Deferred.makeUnsafe<void>();
    const wait = Deferred.await(over);
    away.add(wait);
    return work.pipe(
      Effect.ensuring(
        Effect.suspend(() => {
          away.delete(wait);
          return Deferred.succeed(over, undefined);
        }),
      ),
    );
  });

/**
 * Runs what a screen has queued, if there is one. All that began with a gesture
 * goes through that queue, to the last write it left to send, and only a test
 * empties it: left alone, it stops at the first answer that came late.
 */
const drawn = Effect.serviceOption(TestHost.TestHost).pipe(
  Effect.map(Option.map(({ budget, drain }) => drain(budget))),
);

/** One step for every fiber, once no other thread works for us. */
const step = Effect.suspend(() => Effect.forEach([...away], identity, { concurrency: 1, discard: true })).pipe(
  Effect.andThen(Effect.yieldNow),
  Effect.andThen(drawn),
);

/**
 * One turn for everyone. It ends with a round of the timers, which ring in the
 * order they were set: so did those a screen sets to see whether it settled.
 */
export const turn = step.pipe(
  Effect.repeat({ times: 9 }),
  Effect.andThen(TestClock.withLive(Effect.sleep('1 millis'))),
);

/** Lets everything asked for so far be done, but what waits for time to pass. */
export const settled = Effect.repeat(turn, { times: 50 });

/**
 * Tries this until it goes through: what goes on by itself does not say when it
 * is done. A turn is as much work on a slow machine as on a fast one, so what
 * is still missing after all of them would never come.
 */
export const eventually = <A, E, R>(attempt: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
  attempt.pipe(
    // An expectation that is not met is thrown.
    Effect.sandbox,
    Effect.retry({ times: 500, while: () => Effect.as(turn, true) }),
    Effect.catch(Effect.failCause),
  );
