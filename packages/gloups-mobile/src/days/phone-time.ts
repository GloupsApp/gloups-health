import { dayKey } from "@gloups/domain/rules/calendar";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Subscription from "effect/ui/Subscription";

import { inFront, phoneZone } from "#sync/moments";

/** The time a page draws with, read once so that all of it agrees. */
export const PhoneTime = Schema.Struct({
  /** Today on the phone's clock, `YYYY-MM-DD`. */
  date: Schema.String,
  now: Schema.Int,
  timeZone: Schema.String,
});
export type PhoneTime = typeof PhoneTime.Type;

const MINUTE_MS = 60_000;

const read = Effect.gen(function* () {
  const now = yield* Clock.currentTimeMillis;
  const timeZone = yield* phoneZone;

  return { date: dayKey(now, timeZone), now, timeZone };
});

const nextMinute = Effect.gen(function* () {
  const now = yield* Clock.currentTimeMillis;
  yield* Effect.sleep(MINUTE_MS - (now % MINUTE_MS));

  return yield* read;
});

/**
 * The time at once, then on each minute, so a page turns with the day. A phone
 * stops its timers behind another app: it is read again on the way back.
 */
const minutes: Stream.Stream<PhoneTime> = inFront.pipe(
  Stream.switchMap((isInFront) =>
    isInFront
      ? read.pipe(
          Stream.fromEffect,
          Stream.concat(Stream.fromEffectRepeat(nextMinute))
        )
      : Stream.empty
  )
);

/** Tells a page the time for as long as it is drawn. */
export const ticking = <Msg>(
  ticked: (tick: { readonly time: PhoneTime }) => Msg
) =>
  Subscription.make(
    "phone time",
    Stream.map(minutes, (time) => ticked({ time }))
  );
