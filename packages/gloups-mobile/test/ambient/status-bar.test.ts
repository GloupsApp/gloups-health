import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Predicate from "effect/Predicate";
import { Locator, TestHost } from "effect/ui/testing";

import * as Locales from "../../src/native/services/Locales.ts";
import { benchIn, phone } from "../kit/bench.ts";

/** The clock of a phone whose owner has just changed it. */
const clock = { hours24: false };

layer(
  Layer.provideMerge(
    Layer.succeed(
      Locales.Locales,
      Locales.Locales.of({
        current: Effect.succeed([]),
        hours24: Effect.sync(() => clock.hours24),
      })
    ),
    phone
  ),
  { buildPerTest: true }
)("the phone's settings", (it) => {
  it.effect("are read again as someone comes back from them", () =>
    Effect.gen(function* () {
      const device = yield* TestDevice.TestDevice;
      const { play } = yield* benchIn({ os: "android" })((h) =>
        h.text.children(
          `${h.reads.app.hours24 ? "24" : "12"} ${h.reads.app.largeText ? "large" : "usual"}`
        )
      );
      yield* TestHost.settle;
      yield* play.expect(Locator.text("12 usual")).toExist();

      device.setAppState("background");
      clock.hours24 = true;
      device.setFontScale(1.75);
      device.setAppState("active");
      yield* TestHost.settle;

      yield* play.expect(Locator.text("24 large")).toExist();
    })
  );
});

layer(phone, { buildPerTest: true })("the clock", (it) => {
  it.effect("can be read on every window of the app, by day and by night", () =>
    Effect.gen(function* () {
      const device = yield* TestDevice.TestDevice;
      yield* benchIn({ os: "android" })((h) => h.view);
      yield* TestHost.settle;

      // Back leaves the app: Android gives it a new window when it returns.
      device.setAppState("background");
      device.setAppState("active");
      yield* TestHost.settle;
      device.setColorScheme("dark");
      yield* TestHost.settle;

      expect(
        Arr.filter(device.log(), Predicate.isTagged("StatusBarStyle"))
      ).toMatchObject([
        { style: "dark-content" },
        { style: "dark-content" },
        { style: "light-content" },
      ]);
    })
  );
});
