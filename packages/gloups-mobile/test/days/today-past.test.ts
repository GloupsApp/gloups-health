import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import { Outbox } from "@gloups/client/Outbox";
import { addDays } from "@gloups/domain/rules/calendar";
import { settled } from "@gloups/domain/testing/turns";
import * as Arr from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { Locator, TestHost } from "effect/ui/testing";

import { date, eventually, logged } from "../sync/journal.ts";
import { eachOf, earlier, today } from "./journal-page.ts";
import { called, firstOf, written } from "./locate.ts";
import { elsewhere, remembered, world } from "./signed-in.ts";

const page = Locator.tag("scroll");
/** The names of the past days on screen. */
const names = Locator.make("the names of days", (root) =>
  Arr.filter(
    Locator.elements(root),
    ({ props }) => props?.["accessibilityHint"] === "Opens this day"
  )
);

const HEIGHT = 700;
const scrolled = (y: number, contentHeight = 100_000) => ({
  contentHeight,
  contentWidth: 390,
  height: HEIGHT,
  width: 390,
  x: 0,
  y,
});

layer(world, { buildPerTest: true })("the days before today", (it) => {
  it.effect("keep coming, with no hole between two of them", () =>
    Effect.gen(function* () {
      const days = Arr.range(1, 40);
      const { play, shows } = yield* today(
        eachOf({ days }).pipe(
          Effect.andThen(
            remembered(Arr.map(days, (one) => addDays(date, -one)))
          )
        )
      );
      yield* shows(called(/^Yesterday, 130 calories/u));
      yield* play.fire(page, "layout", {
        layout: { height: HEIGHT, width: 390, x: 0, y: 0 },
      });
      const seen = new Set<unknown>();

      for (let y = 0; y < 40 * 3 * 64; y += HEIGHT / 2) {
        yield* play
          .fire(page, "scroll", scrolled(y))
          .pipe(Effect.andThen(play.expectIgnored().pipe(Effect.ignoreCause)));
        // Nobody scrolls past what is there: the days before come first.
        yield* eventually(
          TestHost.settle.pipe(
            Effect.andThen(
              Effect.sync(() =>
                Arr.map(play.root.pending(), ({ _tag }) => _tag)
              )
            )
          ),
          []
        );

        for (const name of Locator.all(play.root.get(page), names)) {
          seen.add(name.props?.["accessibilityLabel"]);
        }
      }

      expect(seen.size).toBe(days.length);
      yield* shows(written("That's your whole journal."));
    })
  );

  it.effect("show what waits on them, before the server hears of it", () =>
    Effect.gen(function* () {
      const { app, network, shows } = yield* today(
        eachOf({ days: [1, 3] }).pipe(
          Effect.andThen(remembered(["2026-12-20", "2026-12-18"]))
        )
      );
      yield* shows(called(/^Yesterday, 130 calories/u));
      network.up = false;
      const { add } = Context.get(app, Outbox);
      yield* add({ write: logged(earlier({ days: 1, mealId: "a" })) }, "a");
      yield* shows(called(/^Yesterday, 260 calories/u));
      yield* add({ write: logged(earlier({ days: 2, mealId: "b" })) }, "b");
      yield* shows(called(/^Saturday, December 19, 130 calories/u));

      // Still there once the server has them, which nobody asks again.
      network.up = true;
      yield* TestClock.adjust("2 minutes");
      yield* TestHost.settle;
      yield* shows(called(/^Yesterday, 260 calories/u));
      yield* shows(called(/^Saturday, December 19, 130 calories/u));
    })
  );

  it.effect("are asked again when the page is pulled", () =>
    Effect.gen(function* () {
      const { play, shows } = yield* today(
        eachOf({ days: [1] }).pipe(Effect.andThen(remembered(["2026-12-20"])))
      );
      yield* shows(called(/^Yesterday, 130 calories/u));
      yield* elsewhere(earlier({ days: 1, mealId: "other" }));
      yield* remembered(["2026-12-20"]);
      yield* settled;
      const control = Locator.tag("refreshControl");
      yield* play.fire(control, "refresh", {});
      yield* shows(called(/^Yesterday, 260 calories/u));
      yield* TestHost.settle;
      expect(play.root.get(control).props?.["value"]).toBe(false);
    })
  );

  it.effect("leave the title for a bar, which brings the top back", () =>
    Effect.gen(function* () {
      const device = yield* TestDevice.TestDevice;
      const { play, press, props, shows } = yield* today(
        eachOf({ days: [1] }).pipe(Effect.andThen(remembered(["2026-12-20"])))
      );
      yield* shows(called(/^Yesterday, 130 calories/u));
      const bar = Locator.make("the bar", (root) =>
        Arr.filter(
          Locator.elements(root),
          ({ props: own }) =>
            own?.["importantForAccessibility"] !== undefined &&
            own["position"] === "absolute" &&
            own["top"] === 0
        )
      );
      const reads = () => props(bar)["importantForAccessibility"];
      const top = reads();
      yield* play.fire(page, "scroll", scrolled(30));
      const scrolledAway = reads();
      yield* play.fire(page, "scroll", scrolled(0));

      expect([top, scrolledAway, reads()]).toStrictEqual([
        "no-hide-descendants",
        "auto",
        "no-hide-descendants",
      ]);
      yield* press("2,406 calories left");
      expect(device.log()).toContainEqual(
        expect.objectContaining({ args: [0, -47, true], name: "scrollTo" })
      );
      expect(props(page)["scrollEnabled"]).toBe(true);
    })
  );

  it.effect("let native go up to the clock, and no lower than the end", () =>
    Effect.gen(function* () {
      const device = yield* TestDevice.TestDevice;
      const { play, press, props, shows } = yield* today(eachOf({ days: [0] }));
      yield* shows(written("Lunch"));
      const goesPast = () => props(page)["scrollToOverflowEnabled"];
      const top = goesPast();
      yield* play.fire(firstOf(written("Lunch")), "layout", {
        layout: { height: 400, width: 390, x: 0, y: 460 },
      });
      yield* play.fire(page, "scroll", scrolled(30, HEIGHT + 90));

      // Native stops at the end of the page on its own, but at 0 too: under
      // the clock, short of the title.
      expect([top, goesPast()]).toStrictEqual([false, true]);
      yield* press(/^Eaten, 130/u);
      expect(device.log()).toContainEqual(
        expect.objectContaining({ args: [0, 90, true], name: "scrollTo" })
      );
    })
  );
});
