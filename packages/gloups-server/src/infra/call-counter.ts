import * as Cloudflare from '@alchemy.run/cloudflare';
import { Clock, Effect, Ref } from 'effect';

const MINUTE = 60_000;

/** Lets so many calls through, then none until a minute has passed since the first. */
export const makeMinute = Effect.map(Ref.make({ calls: 0, endsAt: 0 }), (kept) => (limit: number) =>
  Effect.flatMap(Clock.currentTimeMillis, (now) =>
    Ref.modify(kept, (before) => {
      const { calls, endsAt } = now < before.endsAt ? before : { calls: 0, endsAt: now + MINUTE };
      return calls < limit ? [true, { calls: calls + 1, endsAt }] : [false, { calls, endsAt }];
    }),
  ),
);

/**
 * One object for each thing counted, in one place for the whole world.
 * Cloudflare's own counters are faster, but each of its machines keeps its own
 * and hears of the others late: a few calls a minute pass under them unseen.
 * It writes nothing down: a minute is shorter than Cloudflare keeps one idle.
 */
export class CallCounter extends Cloudflare.DurableObject<CallCounter>()(
  'CallCounter',
  makeMinute.pipe(
    Effect.map((take) => ({ take })),
    Effect.succeed,
  ),
) {}
