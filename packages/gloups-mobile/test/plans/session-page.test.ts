import { expect, layer as suite } from "@effect/vitest";
import { GloupsApi } from "@gloups/domain/GloupsApi.api";
import { CallOffBatch } from "@gloups/domain/Kitchen/CallOffBatch.command";
import { Cooking } from "@gloups/domain/Kitchen/Cooking.aggregate";
import { ShoppingList } from "@gloups/domain/Kitchen/ShoppingList.aggregate";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as TestClock from "effect/testing/TestClock";
import { Locator, TestHost } from "effect/ui/testing";

import { timerId } from "../../src/native/services/Notifications.ts";
import { BatchSessionPage } from "../../src/pages/batch/session.ts";
import { AppRoute } from "../../src/routes.ts";
import { behindTheScreens } from "../../src/sync/behind.ts";
import { labelled } from "../kit/bench.ts";
import { aMoment, eventually, now, sam } from "../sync/journal.ts";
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

const checkedState = (
  { props }: { readonly props: (at: Locator.Locator) => object },
  label: string
) => props(labelled(label));

suite(layer, { buildPerTest: true })("a session being cooked", (it) => {
  it.effect("starts with the shopping, ticked on the list too", () =>
    Effect.gen(function* () {
      const { drawn, network, play, press } = yield* page;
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
        title: "Roast chicken: time's up",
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

  it.effect(
    "has nothing ring for a session that is gone, page or no page",
    () =>
      Effect.gen(function* () {
        yield* confirmBatch;
        const { scheduled, services } = yield* makeKitchen;
        const id = timerId(0);
        scheduled.set(id, {
          at: now + 40 * 60_000,
          body: "Roast the chicken",
          href: "/batch/session",
          id,
          title: "Roast chicken: time's up",
        });
        yield* Effect.gen(function* () {
          yield* aMoment;
          expect([...scheduled.keys()]).toStrictEqual([id]);

          // As the page does, which closes at once, or another phone.
          yield* GloupsApi.Client.use((api) =>
            api.CallOffBatch(
              CallOffBatch.make({ batchId: "batch-1", person: sam }),
              { commandId: "no-1" }
            )
          );
          yield* holds(() => {
            expect(scheduled.size).toBe(0);
          });
        }).pipe(
          Effect.provide(
            behindTheScreens({ person: sam, shopping: Stream.never })
          ),
          Effect.provideContext(services)
        );
      })
  );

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
