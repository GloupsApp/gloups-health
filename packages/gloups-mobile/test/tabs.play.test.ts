import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { Locator } from "effect/ui/testing";

import { type Report, Telemetry } from "../src/telemetry/Telemetry.ts";
import { app, phone } from "./app-on-phone.ts";

const tracked: Report[] = [];

const counting = Layer.sync(Telemetry, () => {
  tracked.length = 0;

  return {
    flush: Effect.void,
    track: (report) =>
      Effect.sync(() => {
        tracked.push(report);
      }),
  };
});

layer(Layer.merge(phone({ os: "ios" }), counting), { buildPerTest: true })(
  "the tabs",
  (it) => {
    it.effect("count each one that is opened, once", () =>
      Effect.gen(function* () {
        const { play } = yield* app;
        const select = (selectedScreenKey: string, provenance: number) =>
          play.fire(Locator.tag("rnsTabs"), "tabSelected", {
            provenance,
            selectedScreenKey,
          });

        yield* select("kitchen", 1);
        yield* select("kitchen", 2);
        yield* select("progress", 3);
        yield* select("settings", 4);
        yield* select("today", 5);

        expect(tracked).toStrictEqual(
          Arr.map(["cuisine", "progress", "settings", "home"], (operation) => ({
            name: "screen",
            operation,
            outcome: "success",
          }))
        );
      })
    );
  }
);
