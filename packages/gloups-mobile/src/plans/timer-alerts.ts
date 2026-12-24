// The alerts the phone rings by itself, for the timers of the session cooked.
import type { PersonId } from "@gloups/domain/Person.id";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import { isTimer, Notifications } from "#native/services/Notifications";

import { readProgress } from "./kept.ts";

export const Alert = Schema.Struct({
  at: Schema.Int,
  body: Schema.String,
  id: Schema.String,
  title: Schema.String,
});

/**
 * One change after another: an older one would plan again what a newer one took
 * away. There is one for the app, as a change outlives the page that asked.
 */
const turn = Semaphore.makeUnsafe(1);

// Without them, the page still shows and shakes.
const inTurn = <E, R>(change: Effect.Effect<void, E, R>) =>
  change.pipe(
    Effect.ignore,
    Semaphore.withPermit(turn),
    Effect.uninterruptible
  );

/** Leaves the phone with these alerts, and no other of a timer. */
export const setAlerts = (alerts: readonly (typeof Alert.Type)[]) =>
  Effect.gen(function* () {
    const notifications = yield* Notifications;
    const now = yield* Clock.currentTimeMillis;
    yield* notifications.cancelWhere(isTimer);
    yield* Effect.forEach(
      Arr.filter(alerts, ({ at }) => at > now),
      (alert) => notifications.schedule({ ...alert, href: "/batch/session" }),
      { concurrency: 1, discard: true }
    );
  }).pipe(inTurn);

/** Drops the alerts of any session but this one, null when nothing cooks. */
export const keepAlertsOf = ({
  batchId,
  person,
}: {
  readonly batchId: string | null;
  readonly person: PersonId;
}) =>
  Effect.gen(function* () {
    const notifications = yield* Notifications;
    // The timers are the ones of the session whose progress is kept.
    const progress = yield* readProgress(person);

    if (progress?.batchId !== batchId) {
      yield* notifications.cancelWhere(isTimer);
    }
  }).pipe(inTurn);
