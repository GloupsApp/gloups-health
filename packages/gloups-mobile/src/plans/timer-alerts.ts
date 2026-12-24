// The alerts the phone rings by itself, for the timers of the session cooked.
import type { CookingSession } from "@gloups/domain/Kitchen/CookingSession";
import type { PersonId } from "@gloups/domain/Person.id";
import type { Language } from "@gloups/domain/rules/language";
import * as Arr from "effect/Array";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";

import { t } from "#i18n/index";
import {
  isTimer,
  Notifications,
  timerId,
} from "#native/services/Notifications";
import { spokenLanguage } from "#sync/language";

import type { Timer } from "./components/TimerCapsule.ts";
import { type Progress, readProgress } from "./kept.ts";

export const Alert = Schema.Struct({
  at: Schema.Int,
  body: Schema.String,
  id: Schema.String,
  title: Schema.String,
});

/** The timers of a session whose step is not ticked off. */
export const timersOf = ({
  progress,
  session,
}: {
  readonly progress: Progress;
  readonly session: CookingSession;
}): (typeof Timer.Type)[] =>
  Arr.flatMap(progress.timers, ({ endsAt, step: place }) => {
    const step = session.steps[place];

    if (step === undefined || Arr.contains(progress.checked, place)) {
      return [];
    }

    const { minutes, recipe, text } = step;
    const dish = recipe === null ? undefined : session.recipes[recipe];

    return [{ endsAt, minutes, name: dish?.title ?? text, step: place, text }];
  });

/** What the phone says as each timer ends. */
export const alertsOf = ({
  language,
  timers,
}: {
  readonly language: Language;
  readonly timers: readonly (typeof Timer.Type)[];
}): readonly (typeof Alert.Type)[] =>
  Arr.map(timers, ({ endsAt, name, step, text }) => ({
    at: endsAt,
    body: text,
    id: timerId(step),
    title: t(language, "planning.session.alert", { what: name }),
  }));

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

/** Plans those still to come, each in the place of the one it had. */
const plan = Effect.fnUntraced(function* (
  alerts: readonly (typeof Alert.Type)[]
) {
  const notifications = yield* Notifications;
  const now = yield* Clock.currentTimeMillis;
  yield* Effect.forEach(
    Arr.filter(alerts, ({ at }) => at > now),
    (alert) => notifications.schedule({ ...alert, href: "/batch/session" }),
    { concurrency: 1, discard: true }
  );
});

/** Leaves the phone with these alerts, and no other of a timer. */
export const setAlerts = (alerts: readonly (typeof Alert.Type)[]) =>
  Notifications.use(({ cancelWhere }) => cancelWhere(isTimer)).pipe(
    Effect.andThen(plan(alerts)),
    inTurn
  );

/**
 * Drops the alerts of any session but this one, null when nothing cooks, and
 * plans again those of this one. Android drops every exact alarm of an app that
 * may no longer set them, and closes it: only its next launch can put them back.
 */
export const keepAlertsOf = ({
  isFresh,
  person,
  session,
}: {
  /** What was saved may be older than the timers: it drops none of them. */
  readonly isFresh: boolean;
  readonly person: PersonId;
  readonly session: CookingSession | null;
}) =>
  Effect.gen(function* () {
    const notifications = yield* Notifications;
    // The timers are the ones of the session whose progress is kept.
    const progress = yield* readProgress(person);

    if (session !== null && progress?.batchId === session.id) {
      const language = yield* spokenLanguage;
      // The others stay: without exact alarms, one that ended may still ring.
      yield* plan(
        alertsOf({ language, timers: timersOf({ progress, session }) })
      );
    } else if (isFresh) {
      yield* notifications.cancelWhere(isTimer);
    }
  }).pipe(inTurn);
