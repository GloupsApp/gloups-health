import * as Appearance from "@effect/ui-native/kit/Appearance";
import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Locator, Play, TestHost } from "effect/ui/testing";

import { App, background } from "../src/App.ts";

for (const os of ["ios", "android"] as const) {
  layer(Layer.merge(TestHost.layer(), TestDevice.layer(os)))(os, (it) => {
    it.effect("takes the phone's colours, and follows them", () =>
      Effect.gen(function* () {
        const device = yield* TestDevice.TestDevice;
        device.setColorScheme("dark");

        const { root } = yield* Play.make(
          App,
          Effect.map(Appearance.get, (scheme) => ({ scheme }))
        );

        const colour = () =>
          root.get(Locator.testId("app")).props?.["backgroundColor"];

        const before = colour();
        device.setColorScheme("light");
        yield* TestHost.settle;

        expect([before, colour()]).toStrictEqual([
          background.dark,
          background.light,
        ]);
      })
    );
  });
}
