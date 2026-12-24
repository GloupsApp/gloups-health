import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";

import * as Notifications from "../../src/native/services/Notifications.ts";
import { setAlerts } from "../../src/plans/timer-alerts.ts";

const chicken = {
  at: 40 * 60_000,
  body: "Roast the chicken",
  id: Notifications.timerId(0),
  title: "Time's up: Roast chicken",
};

it.effect("an older change never plans again what a newer one took away", () =>
  Effect.gen(function* () {
    const scheduled = new Map();
    const phone = yield* Notifications.Notifications.pipe(
      Effect.provide(Notifications.layerTest({ scheduled }))
    );
    const answered = yield* Deferred.make<void>();
    const setting = (alerts: Parameters<typeof setAlerts>[0]) =>
      setAlerts(alerts).pipe(
        Effect.provideService(Notifications.Notifications, {
          ...phone,
          // Native takes its time to plan one.
          schedule: (alert) =>
            Effect.andThen(Deferred.await(answered), phone.schedule(alert)),
        }),
        Effect.forkChild({ startImmediately: true })
      );

    const started = yield* setting([chicken]);
    const ticked = yield* setting([]);
    yield* Effect.yieldNow;
    yield* Deferred.succeed(answered, undefined);
    yield* Fiber.join(started);
    yield* Fiber.join(ticked);

    expect([...scheduled.keys()]).toStrictEqual([]);
  })
);
