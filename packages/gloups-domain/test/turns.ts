import * as Effect from 'effect/Effect';
import { vi } from 'vitest';

/*
 * The engine names what it does after a digest, which another thread works
 * out: on a busy machine that takes longer than any number of turns.
 */
const digest = crypto.subtle.digest.bind(crypto.subtle);
const digesting = new Set<Promise<ArrayBuffer>>();
vi.spyOn(crypto.subtle, 'digest').mockImplementation((algorithm, data) => {
  const asked = digest(algorithm, data).finally(() => digesting.delete(asked));
  digesting.add(asked);
  return asked;
});

/** One turn for everyone, once no digest is being worked out. */
const turn = Effect.promise(() => Promise.all(digesting)).pipe(Effect.andThen(Effect.yieldNow));

/** Lets everything asked for so far be done, but what waits for time to pass. */
export const settled = Effect.repeat(turn, { times: 500 });
