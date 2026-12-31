import * as Cloudflare from '@alchemy.run/cloudflare';
import type { RuntimeContext } from 'alchemy';
import { Clock, Context, Duration, Effect, Layer } from 'effect';
import { Digest } from 'effect/crypto';
import { bindingContext } from '../binding-context.ts';
import { digestToken } from '../Identity/AgentToken.ts';

const MINUTE = Duration.toMillis('1 minute');
const KEY = 'minute';

type Storage = Cloudflare.DurableObjectState['Service']['storage'];

interface Minute {
  readonly calls: number;
  readonly endsAt: number;
}

/** What the counter uses of its object's storage. */
export interface CounterStorage extends Pick<Storage, 'setAlarm' | 'deleteAll'> {
  readonly kv: {
    readonly get: (key: string) => Minute | undefined;
    readonly put: (key: string, value: Minute) => void;
  };
}

/**
 * Lets so many calls through, then none until a minute has passed since the first.
 * The minute is written down, because Cloudflare forgets what an object holds in
 * memory after 10 seconds without a call. Its alarm erases it.
 */
export const makeCounter = (storage: CounterStorage) => {
  /** The minute under way, if there is one. */
  const running = Effect.map(Clock.currentTimeMillis, (now) => {
    const kept = storage.kv.get(KEY);
    return { now, minute: kept !== undefined && now < kept.endsAt ? kept : undefined };
  });
  return {
    take: (limit: number) =>
      Effect.gen(function* () {
        const { now, minute } = yield* running;
        const { calls, endsAt } = minute ?? { calls: 0, endsAt: now + MINUTE };
        if (calls >= limit) return false;
        // Nothing waits between the read and this, so no other call comes in between.
        storage.kv.put(KEY, { calls: calls + 1, endsAt });
        if (minute === undefined) yield* storage.setAlarm(endsAt);
        return true;
      }),
    /** Late, it can find the next minute under way: it comes back when that one ends. */
    alarm: () =>
      Effect.flatMap(running, ({ minute }) =>
        minute === undefined ? storage.deleteAll() : storage.setAlarm(minute.endsAt),
      ),
  };
};

/** One object for each thing counted. */
class CallCounter extends Cloudflare.DurableObject<
  CallCounter,
  { readonly take: (limit: number) => Effect.Effect<boolean, never, RuntimeContext> }
>()('CallCounter') {}

const CallCounterLive = CallCounter.make(
  Effect.map(Cloudflare.DurableObjectState, ({ storage }) => Effect.sync(() => makeCounter(storage))),
);

const makeStrictCounter = Effect.gen(function* () {
  const counters = yield* CallCounter;
  const digest = yield* Digest.Digest;
  const host = yield* bindingContext;
  return {
    /** Whether one more call under this key stays within so many a minute, wherever the others were answered. */
    take: Effect.fn('StrictCounter.take')(function* (key: string, limit: number) {
      // Named after a digest: the key may hold an address.
      const name = yield* digestToken(key).pipe(Effect.provideService(Digest.Digest, digest));
      return yield* counters.jurisdiction('eu').getByName(name).take(limit).pipe(Effect.provideContext(host));
    }),
  };
});

/**
 * Counts in one place for the whole world, at the price of a trip there.
 * Cloudflare's own counters are faster, but each of its machines keeps its own
 * and hears of the others late: a few calls a minute pass under them unseen.
 */
export class StrictCounter extends Context.Service<StrictCounter, Effect.Success<typeof makeStrictCounter>>()(
  '@gloups/server/Edge/StrictCounter',
) {}

export const StrictCounterLive = Layer.effect(StrictCounter, makeStrictCounter).pipe(
  Layer.provide([CallCounterLive, Digest.layerWebCrypto]),
);
