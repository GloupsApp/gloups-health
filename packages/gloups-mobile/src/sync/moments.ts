import * as AppState from "@effect/ui-native/kit/AppState";
import { dayKey, dayWindow } from "@gloups/domain/rules/calendar";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import { identity } from "effect/Function";
import * as Stream from "effect/Stream";

/** Whether the app is in front: now, then each time that changes. */
export const inFront: Stream.Stream<boolean> = Stream.merge(
  AppState.changes,
  Stream.fromEffect(AppState.get)
).pipe(
  Stream.map((state) => state === "active"),
  Stream.changes
);

/** Each time the app comes to the front, its start included. */
export const returns = Stream.filter(inFront, identity);

/** The clock the phone shows, which also cuts Health's days. */
export const phoneZone = Effect.sync(
  () => new Intl.DateTimeFormat().resolvedOptions().timeZone
);

const dateNow = Effect.gen(function* () {
  const zone = yield* phoneZone;
  const now = yield* Clock.currentTimeMillis;

  return dayKey(now, zone);
});

const nextDate = Effect.gen(function* () {
  const zone = yield* phoneZone;
  const now = yield* Clock.currentTimeMillis;
  yield* Effect.sleep(dayWindow(dayKey(now, zone), zone).end + 1 - now);

  return yield* dateNow;
});

/**
 * Today on the phone's clock, then each day after it. A phone stops its timers
 * behind another app, so it looks again on the way back.
 */
export const today: Stream.Stream<string> = returns.pipe(
  Stream.switchMap(() =>
    Stream.fromEffect(dateNow).pipe(
      Stream.concat(Stream.fromEffectRepeat(nextDate))
    )
  ),
  Stream.changes
);
