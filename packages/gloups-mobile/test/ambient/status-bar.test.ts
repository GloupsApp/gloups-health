import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import { TestHost } from "effect/ui/testing";

import { benchIn, phone } from "../kit/bench.ts";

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
