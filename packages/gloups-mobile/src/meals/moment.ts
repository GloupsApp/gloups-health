import { dayOf } from "@gloups/domain/Day/Day.id";
import type { PersonId } from "@gloups/domain/Person.id";
import { atWallClock, dayKey, Instant } from "@gloups/domain/rules/calendar";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as Subscription from "effect/ui/Subscription";

import { phoneZone, returns } from "#sync/moments";

/** The time, and the clock the phone shows it on. */
export const Moment = Schema.Struct({ now: Instant, zone: Schema.String });
export type Moment = typeof Moment.Type;

export const moment: Effect.Effect<Moment> = Effect.gen(function* () {
  const now = yield* Clock.currentTimeMillis;
  const zone = yield* phoneZone;

  return { now, zone };
});

const nextMinute = Effect.delay(moment, "1 minute");
const minutes = moment.pipe(
  Stream.fromEffect,
  Stream.concat(Stream.fromEffectRepeat(nextMinute))
);

/** The time as the page opens, each minute, and as the app comes back. */
export const onMinute = <Msg>(handler: (at: Moment) => Msg) =>
  Subscription.make(
    "meals/minute",
    returns.pipe(
      Stream.switchMap(() => minutes),
      Stream.map(handler)
    )
  );

const NOON = 12 * 60;

interface Noted {
  readonly at: Moment;
  /** The past day it is added to. Without it, the meal is eaten now. */
  readonly date: string | undefined;
}

/** When a meal is noted at: now, or noon of the past day. */
export const notedAt = ({ at: { now, zone }, date }: Noted): number =>
  date === undefined ? now : atWallClock(date, NOON, zone);

/** The day a meal goes to. */
export const dayAt = ({
  at: { now, zone },
  date,
  person,
}: Noted & { readonly person: PersonId }) =>
  dayOf(person, date ?? dayKey(now, zone));
