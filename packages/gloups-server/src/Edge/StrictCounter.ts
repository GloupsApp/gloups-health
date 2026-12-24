import * as Cloudflare from '@alchemy.run/cloudflare';
import { Clock, Context, Duration, Effect, Layer, Ref } from 'effect';
import { Digest } from 'effect/crypto';
import { bindingContext } from '../binding-context.ts';
import { digestToken } from '../Identity/AgentToken.ts';

const MINUTE = Duration.toMillis('1 minute');

/** Lets so many calls through, then none until a minute has passed since the first. */
export const makeMinute = Effect.map(Ref.make({ calls: 0, endsAt: 0 }), (kept) => (limit: number) =>
  Effect.flatMap(Clock.currentTimeMillis, (now) =>
    Ref.modify(kept, (before) => {
      const { calls, endsAt } = now < before.endsAt ? before : { calls: 0, endsAt: now + MINUTE };
      return calls < limit ? [true, { calls: calls + 1, endsAt }] : [false, { calls, endsAt }];
    }),
  ),
);

/** One object for each thing counted. It writes nothing down: a minute is shorter than Cloudflare keeps one idle. */
class CallCounter extends Cloudflare.DurableObject<
  CallCounter,
  { readonly take: (limit: number) => Effect.Effect<boolean> }
>()('CallCounter') {}

const CallCounterLive = makeMinute.pipe(
  Effect.map((take) => ({ take })),
  Effect.succeed,
  (minute) => CallCounter.make(minute),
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
