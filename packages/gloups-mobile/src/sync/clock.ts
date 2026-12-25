import { dayKey, Instant } from "@gloups/domain/rules/calendar";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Command from "effect/ui/Command";
import * as Subscription from "effect/ui/Subscription";

import { formatIn } from "#i18n/format";
import { phoneZone } from "#native/phone-zone";

import { inFront } from "./moments.ts";

/** The time a page draws with, read once so that all of it agrees. */
export const PhoneTime = Schema.Struct({
  now: Instant,
  /** Today on the phone's clock, `YYYY-MM-DD`. */
  date: Schema.String,
  /** The clock the phone shows it on. */
  zone: Schema.String,
});
export type PhoneTime = typeof PhoneTime.Type;

export const phoneTime: Effect.Effect<PhoneTime> = Effect.gen(function* () {
  const now = yield* Clock.currentTimeMillis;
  const zone = yield* phoneZone;
  // Before anything is drawn with it: the phone may have travelled.
  yield* Effect.sync(() => formatIn(zone));

  return { date: dayKey(now, zone), now, zone };
});

/** The time once, for a page that does not follow it. */
export const ReadTime = Command.make("sync/ReadTime", {}, () => phoneTime);

const MINUTE_MS = 60_000;

const nextMinute = Effect.gen(function* () {
  const now = yield* Clock.currentTimeMillis;
  yield* Effect.sleep(MINUTE_MS - (now % MINUTE_MS));

  return yield* phoneTime;
});

/**
 * The time at once, then on each minute, so that every page turns with the day
 * together. A phone stops its timers behind another app: it is read again on
 * the way back.
 */
const minutes: Stream.Stream<PhoneTime> = inFront.pipe(
  Stream.switchMap((isInFront) =>
    isInFront
      ? phoneTime.pipe(
          Stream.fromEffect,
          Stream.concat(Stream.fromEffectRepeat(nextMinute))
        )
      : Stream.empty
  )
);

/** Tells a page the time for as long as it is drawn. */
export const ticking = <Msg>(ticked: (time: PhoneTime) => Msg) =>
  Subscription.make("phone time", Stream.map(minutes, ticked));
