import { dayKey, Instant } from "@gloups/domain/rules/calendar";
import { MealType } from "@gloups/domain/rules/meal";
import { mealTypeAt } from "@gloups/domain/rules/slot";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Subscription from "effect/ui/Subscription";

import { phoneZone, returns, today } from "#sync/moments";

/** The time a screen draws with. */
export const Now = Schema.Struct({
  at: Instant,
  /** Today on the phone's clock. */
  date: Schema.String,
  /** The meal this hour is for. */
  moment: MealType,
});
export type Now = typeof Now.Type;

const read = Effect.gen(function* () {
  const at = yield* Clock.currentTimeMillis;
  const zone = yield* phoneZone;

  return Now.make({
    at,
    date: dayKey(at, zone),
    moment: mealTypeAt(at, zone),
  });
});

const nows = Stream.merge(returns, today).pipe(Stream.mapEffect(() => read));

/**
 * The time when a screen opens, each time the app comes back to the front, and
 * at midnight: never in the middle of a render.
 */
export const onNow = <Msg>(told: (now: Now) => Msg) =>
  Subscription.make("now", Stream.map(nows, told));
