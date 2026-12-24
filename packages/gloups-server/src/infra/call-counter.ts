import * as Cloudflare from '@alchemy.run/cloudflare';
import { Clock, Effect } from 'effect';

const MINUTE = 60_000;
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

/**
 * One object for each thing counted, in one place for the whole world.
 * Cloudflare's own counters are faster, but each of its machines keeps its own
 * and hears of the others late: a few calls a minute pass under them unseen.
 */
export class CallCounter extends Cloudflare.DurableObject<CallCounter>()(
  'CallCounter',
  Effect.map(Cloudflare.DurableObjectState, ({ storage }) => Effect.sync(() => makeCounter(storage))),
) {}
