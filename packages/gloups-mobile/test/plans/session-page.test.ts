import { assert, expect, layer as suite } from "@effect/vitest";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { EatPlanned } from "@gloups/domain/Day/EatPlanned.command";
import { RemoveMeal } from "@gloups/domain/Day/RemoveMeal.command";
import { Cooking } from "@gloups/domain/Kitchen/Cooking.aggregate";
import { ShoppingList } from "@gloups/domain/Kitchen/ShoppingList.aggregate";
import { dishOf } from "@gloups/domain/rules/planned";
import { settled } from "@gloups/domain/testing/turns";
import * as Arr from "effect/Array";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as TestClock from "effect/testing/TestClock";
import * as Component from "effect/ui/Component";
import { Locator, TestHost } from "effect/ui/testing";

import { NativeError } from "../../src/native/services/Module.ts";
import * as Notifications from "../../src/native/services/Notifications.ts";
import { BatchSessionPage } from "../../src/pages/batch/session.ts";
import { AppRoute } from "../../src/routes.ts";
import { labelled } from "../kit/bench.ts";
import { answers, eventually, monday, now, sam } from "../sync/journal.ts";
import { confirmBatch } from "./kitchen.ts";
import { alerts, answer, holds, layer, makeKitchen, shows } from "./phone.ts";

const opened = (kitchen: Effect.Success<typeof makeKitchen>) =>
  Effect.gen(function* () {
    const drawn = yield* kitchen.open((h) => BatchSessionPage(h, {}));
    yield* shows(drawn, labelled("Back"));

    return { ...kitchen, ...drawn, drawn };
  });

/** A session said yes to, its shopping still to do. */
const page = Effect.gen(function* () {
  yield* confirmBatch;
  const shown = yield* Effect.flatMap(makeKitchen, opened);
  yield* shows(shown.drawn, Locator.text("Step 1 of 2"));

  return shown;
});

/** The same, at its steps. */
const cooking = Effect.gen(function* () {
  yield* confirmBatch;
  const shown = yield* Effect.flatMap(makeKitchen, opened);
  yield* shows(shown.drawn, labelled("Let's cook"));
  yield* shown.press("Let's cook");

  return shown;
});

const checkedState = (
  { props }: { readonly props: (at: Locator.Locator) => object },
  label: string
) => props(labelled(label));

suite(layer, { buildPerTest: true })("a session being cooked", (it) => {
  it.effect("starts with the shopping, ticked on the list too", () =>
    Effect.gen(function* () {
      const { drawn, network, play, press, went } = yield* page;
      yield* play
        .expect(
          Locator.text(
            "0 of 3 in the cart · everything is also on your grocery list"
          )
        )
        .toExist();
      yield* play
        .expect(Locator.text("for Roast chicken · otherwise: turkey"))
        .toExist();

      yield* press("Chicken");
      yield* shows(drawn, Locator.text(/^1 of 3 in the cart/u));
      yield* eventually(
        ShoppingList.use((lists) => lists.get(sam)).pipe(
          Effect.map(({ items }) =>
            Arr.flatMap(items, ({ checked, name }) => (checked ? [name] : []))
          )
        ),
        ["Chicken"]
      );

      // The shop may have no network.
      network.up = false;
      yield* press("Red beans");
      yield* press("Onions");
      yield* shows(drawn, labelled("Got everything, let's cook"));
      yield* press("Got everything, let's cook");
      yield* play.expect(Locator.text("Session for Tuesday 22")).toExist();
      yield* play
        .expect(
          Locator.text("8 boxes, about 40\u00A0min · Chili, Roast chicken")
        )
        .toExist();
      yield* play.expect(Locator.text("While it cooks")).toExist();
      yield* press("Calculations and sources");
      expect(went).toStrictEqual([AppRoute.Sources()]);

      yield* press("Review the groceries");
      yield* play.expect(Locator.text("Step 1 of 2")).toExist();
    })
  );

  it.effect("keeps the steps and the timers of whoever leaves", () =>
    Effect.gen(function* () {
      yield* confirmBatch;
      const kitchen = yield* makeKitchen;
      yield* Effect.scoped(
        Effect.gen(function* () {
          const { drawn, play, press } = yield* opened(kitchen);
          yield* shows(drawn, labelled("Let's cook"));
          yield* press("Let's cook");
          yield* press("Start a 40-minute timer");
          yield* press("Brown the onions");
          yield* play.expect(Locator.text("1 of 2 steps")).toExist();
          yield* play.expect(Locator.text("40:00")).toExist();
          yield* TestHost.settle;
        })
      );

      yield* TestClock.adjust("10 minutes");
      const { drawn, felt, play, press } = yield* opened(kitchen);
      yield* shows(drawn, Locator.text("30:00"));
      yield* play.expect(Locator.text("1 of 2 steps")).toExist();
      yield* play.expect(labelled("Start a 40-minute timer")).toBeAbsent();
      expect(checkedState(drawn, "Brown the onions")).toMatchObject({
        accessibilityState: { checked: true },
      });

      yield* TestClock.adjust("30 minutes");
      yield* play.expect(Locator.text("It's ready")).toExist();
      yield* play
        .expect(labelled("Roast chicken · Timer 40\u00A0min, it's ready"))
        .toExist();
      expect(felt).toStrictEqual(["success"]);

      yield* press("Check off Roast the chicken");
      yield* play.expect(Locator.text("It's ready")).toBeAbsent();
      yield* play.expect(Locator.text("2 of 2 steps")).toExist();
    })
  );

  it.effect("has the phone ring for a timer, until its step is done", () =>
    Effect.gen(function* () {
      yield* confirmBatch;
      const kitchen = yield* makeKitchen;
      const { scheduled } = kitchen;
      yield* Effect.scoped(
        Effect.gen(function* () {
          const { drawn, press } = yield* opened(kitchen);
          yield* shows(drawn, labelled("Let's cook"));
          yield* press("Let's cook");
          expect(scheduled.size).toBe(0);
          yield* press("Start a 40-minute timer");
          yield* TestHost.settle;
        })
      );
      // Leaving stops nothing.
      const alert = {
        at: now + 40 * 60_000,
        body: "Roast the chicken",
        href: "/batch/session",
        id: "gloups.timer.0",
        title: "Time's up: Roast chicken",
      };
      expect([...scheduled.values()]).toStrictEqual([alert]);

      const { drawn, press } = yield* opened(kitchen);
      yield* shows(drawn, Locator.text("40:00"));
      yield* press("Check off Roast the chicken");
      yield* TestHost.settle;
      expect(scheduled.size).toBe(0);

      // Ticked by mistake: it still has to ring.
      yield* press("Roast the chicken");
      yield* TestHost.settle;
      expect([...scheduled.values()]).toStrictEqual([alert]);
    })
  );

  it.effect("asks to ring from the press that starts a timer, no other", () =>
    Effect.gen(function* () {
      yield* confirmBatch;
      const kitchen = yield* makeKitchen;
      const asked = { count: 0 };
      const scheduled = new Map();
      // Android can ask again after a no.
      const Page = BatchSessionPage.pipe(
        Component.provide(
          Notifications.layerTest({
            answer: "askable",
            asked,
            permission: "askable",
            scheduled,
          })
        )
      );
      const visit = Effect.gen(function* () {
        const drawn = yield* kitchen.open((h) => Page(h, {}));
        yield* shows(drawn, labelled("Back"));

        return drawn;
      });
      yield* Effect.scoped(
        Effect.gen(function* () {
          const drawn = yield* visit;
          yield* shows(drawn, labelled("Let's cook"));
          yield* drawn.press("Let's cook");
          expect(asked.count).toBe(0);
          yield* drawn.press("Start a 40-minute timer");
          yield* TestHost.settle;
          expect(asked.count).toBe(1);
          expect([...scheduled.keys()]).toStrictEqual(["gloups.timer.0"]);
        })
      );

      const drawn = yield* visit;
      yield* shows(drawn, Locator.text("40:00"));
      yield* drawn.press("Check off Roast the chicken");
      yield* drawn.press("Roast the chicken");
      yield* TestHost.settle;
      expect(asked.count).toBe(1);
    })
  );

  it.effect("rings for a timer as soon as it is allowed to", () =>
    Effect.gen(function* () {
      yield* confirmBatch;
      const kitchen = yield* makeKitchen;
      const scheduled = new Map();
      const phone = yield* Notifications.Notifications.pipe(
        Effect.provide(
          Notifications.layerTest({
            answer: "granted",
            permission: "askable",
            scheduled,
          })
        )
      );
      const answered = yield* Deferred.make<void>();
      const Page = BatchSessionPage.pipe(
        Component.provide(
          Layer.succeed(Notifications.Notifications, {
            ...phone,
            request: Effect.andThen(Deferred.await(answered), phone.request),
            // iOS plans nothing before the person says yes.
            schedule: (alert) =>
              Effect.flatMap(phone.permission, (permission) =>
                permission === "granted"
                  ? phone.schedule(alert)
                  : NativeError.make({
                      cause: "not allowed",
                      method: "schedule",
                      module: "ExpoNotificationScheduler",
                    })
              ),
          })
        )
      );
      const drawn = yield* kitchen.open((h) => Page(h, {}));
      yield* shows(drawn, labelled("Let's cook"));
      yield* drawn.press("Let's cook");
      yield* drawn.press("Start a 40-minute timer");
      yield* TestHost.settle;
      expect(scheduled.size).toBe(0);
      yield* Deferred.succeed(answered, undefined);
      yield* holds(() => {
        expect([...scheduled.keys()]).toStrictEqual(["gloups.timer.0"]);
      });
    })
  );

  it.effect("asks once to ring on time, and plans again after a yes", () =>
    Effect.gen(function* () {
      yield* confirmBatch;
      const kitchen = yield* makeKitchen;
      const exactAsked = { count: 0 };
      const planned: string[] = [];
      const phone = yield* Notifications.Notifications.pipe(
        Effect.provide(
          Notifications.layerTest({ exact: "askable", exactAsked })
        )
      );
      const back = yield* Deferred.make<void>();
      const Page = BatchSessionPage.pipe(
        Component.provide(
          Layer.succeed(Notifications.Notifications, {
            ...phone,
            // The system's screen is open until they come back.
            requestExact: Effect.andThen(
              phone.requestExact,
              Effect.as(Deferred.await(back), "granted" as const)
            ),
            schedule: ({ id }) => Effect.sync(() => void planned.push(id)),
          })
        )
      );
      const drawn = yield* kitchen.open((h) => Page(h, {}));
      yield* shows(drawn, labelled("Let's cook"));
      yield* drawn.press("Let's cook");
      yield* drawn.press("Start a 40-minute timer");
      yield* holds(() => {
        expect(planned).toStrictEqual(["gloups.timer.0"]);
      });
      yield* alerts.pipe(answers(["Ring on time?"]));
      expect(exactAsked.count).toBe(0);
      yield* answer("Continue");
      expect(exactAsked.count).toBe(1);

      // They may never come back to this app: nothing waits for it.
      yield* drawn.press("Check off Roast the chicken");
      yield* drawn.press("Roast the chicken");
      yield* holds(() => {
        expect(planned).toHaveLength(2);
      });

      yield* Deferred.succeed(back, undefined);
      yield* holds(() => {
        expect(planned).toHaveLength(3);
      });
    })
  );

  for (const { asks, phone, title, was } of [
    {
      asks: ["Ring on time?"],
      phone: { answer: "granted", permission: "askable" },
      title: "asks to ring on time once it may ring",
    },
    {
      asks: [],
      phone: { answer: "blocked", permission: "askable" },
      title: "asks nothing more of someone who just refused",
    },
    {
      asks: [],
      phone: { exact: "granted" },
      title: "asks nothing when the phone rings on time already",
    },
    {
      asks: [],
      phone: {},
      title: "asks to ring on time once, whatever the answer was",
      was: "1",
    },
  ] satisfies readonly {
    readonly asks: readonly string[];
    readonly phone: Notifications.TestNotifications;
    readonly title: string;
    readonly was?: string;
  }[]) {
    it.effect(title, () =>
      Effect.gen(function* () {
        yield* confirmBatch;
        const kitchen = yield* makeKitchen;
        const exactAsked = { count: 0 };
        const scheduled = new Map();

        if (was !== undefined) {
          yield* kitchen.store.set("gloups.timers.exactAsked", was);
        }

        const Page = BatchSessionPage.pipe(
          Component.provide(
            Notifications.layerTest({
              exact: "askable",
              exactAsked,
              scheduled,
              ...phone,
            })
          )
        );
        const drawn = yield* kitchen.open((h) => Page(h, {}));
        yield* shows(drawn, labelled("Let's cook"));
        yield* drawn.press("Let's cook");
        yield* alerts.pipe(answers([]));
        yield* drawn.press("Start a 40-minute timer");
        yield* TestHost.settle;
        yield* alerts.pipe(answers(asks));

        if (asks.length > 0) {
          yield* answer("Not now");
          yield* kitchen.store
            .get("gloups.timers.exactAsked")
            .pipe(answers("1"));
        }

        expect(exactAsked.count).toBe(0);
        expect([...scheduled.keys()]).toStrictEqual(["gloups.timer.0"]);
      })
    );
  }

  it.effect("rings no more for a timer that ended while nobody looked", () =>
    Effect.gen(function* () {
      yield* confirmBatch;
      const kitchen = yield* makeKitchen;
      yield* Effect.scoped(
        Effect.gen(function* () {
          const { drawn, press } = yield* opened(kitchen);
          yield* shows(drawn, labelled("Let's cook"));
          yield* press("Let's cook");
          yield* press("Start a 40-minute timer");
          yield* TestHost.settle;
        })
      );
      yield* TestClock.adjust("1 hour");
      const { drawn, felt } = yield* opened(kitchen);
      yield* shows(drawn, Locator.text("It's ready"));
      yield* TestClock.adjust("5 seconds");
      expect(felt).toStrictEqual([]);
    })
  );

  it.effect("rings by itself for a timer the phone holds back", () =>
    Effect.gen(function* () {
      const { press, scheduled, shown } = yield* cooking;
      yield* press("Start a 40-minute timer");
      yield* TestClock.adjust("39 minutes");
      expect([...shown]).toStrictEqual([]);
      yield* TestClock.adjust("61 seconds");
      yield* holds(() => {
        expect([...shown]).toStrictEqual(["gloups.timer.0"]);
      });
      // It does not ring a second time, late.
      expect([...scheduled.keys()]).toStrictEqual([]);

      // Done, it leaves the phone's list too.
      yield* press("Check off Roast the chicken");
      yield* holds(() => {
        expect([...shown]).toStrictEqual([]);
      });
    })
  );

  it.effect("does not ring again for one the phone rang for", () =>
    Effect.gen(function* () {
      const { felt, press, scheduled, shown } = yield* cooking;
      yield* press("Start a 40-minute timer");
      yield* TestClock.adjust("39 minutes");
      scheduled.clear();
      yield* TestClock.adjust("61 seconds");
      yield* holds(() => {
        expect(felt).toStrictEqual(["success"]);
      });
      yield* settled;
      expect([...shown]).toStrictEqual([]);
    })
  );

  it.effect("keeps the screen lit while it is open", () =>
    Effect.gen(function* () {
      const kitchen = yield* makeKitchen;
      yield* Effect.scoped(
        Effect.gen(function* () {
          yield* opened(kitchen);
          yield* TestHost.settle;
          expect(kitchen.awake.count).toBe(1);
        })
      );
      yield* TestHost.settle;
      expect(kitchen.awake.count).toBe(0);
    })
  );

  it.effect("is called off once the person is sure, and somebody answers", () =>
    Effect.gen(function* () {
      const { network, press, went } = yield* page;
      yield* press("Cancel this batch");
      yield* answer("Keep");
      network.up = false;
      yield* press("Cancel this batch");
      yield* answer("Cancel the batch");
      const said = yield* alerts;
      expect(said.at(-1)).toBe(
        "The server didn't answer. Try again in a moment."
      );
      yield* answer("OK");
      expect(went).toStrictEqual([]);

      network.up = true;
      yield* press("Cancel this batch");
      yield* answer("Cancel the batch");
      yield* holds(() => {
        expect(went).toStrictEqual([["replaced", AppRoute.Week()]]);
      });
      const { current } = yield* Cooking.use((all) => all.get(sam));
      expect(current).toBeNull();
    })
  );

  it.effect("is called off without losing a box eaten with no network", () =>
    Effect.gen(function* () {
      const { did, network, press, went } = yield* page;
      const tuesday = Day.use((days) => days.get(dayOf(sam, "2026-12-22")));
      const { plans } = yield* tuesday;
      const [box] = plans;
      assert(box !== undefined);
      network.up = false;
      yield* did({
        plan: box,
        write: EatPlanned.make({
          dish: dishOf(box),
          eatenAt: now,
          from: dayOf(sam, "2026-12-22"),
          mealId: "m-1",
          mealType: box.mealType,
          to: monday,
        }),
      });

      network.up = true;
      yield* press("Cancel this batch");
      yield* answer("Cancel the batch");
      yield* holds(() => {
        expect(went).toStrictEqual([["replaced", AppRoute.Week()]]);
      });
      yield* TestClock.adjust("2 minutes");
      // The one eaten stays, and names its meal.
      yield* eventually(
        Effect.map(tuesday, (day) =>
          Arr.map(day.plans, ({ doneMealId }) => doneMealId)
        ),
        ["m-1"]
      );
    })
  );

  it.effect("takes off a box eaten by mistake when it is called off", () =>
    Effect.gen(function* () {
      const { did, network, press, went } = yield* page;
      const day = dayOf(sam, "2026-12-22");
      const plans = Day.use((days) => days.get(day)).pipe(
        Effect.map((tuesday) => tuesday.plans)
      );
      const [box] = yield* plans;
      assert(box !== undefined);
      network.up = false;
      yield* did(
        {
          plan: box,
          write: EatPlanned.make({
            dish: dishOf(box),
            eatenAt: now,
            from: day,
            mealId: "m-1",
            mealType: box.mealType,
            to: day,
          }),
        },
        { write: RemoveMeal.make({ day, mealId: "m-1" }) }
      );

      network.up = true;
      yield* press("Cancel this batch");
      yield* answer("Cancel the batch");
      yield* holds(() => {
        expect(went).toStrictEqual([["replaced", AppRoute.Week()]]);
      });
      yield* TestClock.adjust("2 minutes");
      yield* settled;
      yield* eventually(plans, []);
    })
  );

  it.effect("says it when there is no session", () =>
    Effect.gen(function* () {
      const kitchen = yield* makeKitchen;
      const { drawn, press, went } = yield* opened(kitchen);
      yield* shows(drawn, Locator.text("No session in progress"));
      yield* press("Back");
      expect(went).toStrictEqual(["back"]);
    })
  );

  it.effect("lets someone with nothing saved try again", () =>
    Effect.gen(function* () {
      yield* confirmBatch;
      const kitchen = yield* makeKitchen;
      kitchen.network.up = false;
      const { drawn, press } = yield* opened(kitchen);
      yield* shows(drawn, Locator.text(/^The server didn't answer/u));

      kitchen.network.up = true;
      yield* press("Try again");
      yield* shows(drawn, Locator.text("Step 1 of 2"));
    })
  );
});
