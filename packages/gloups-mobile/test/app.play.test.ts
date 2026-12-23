import type * as Native from "@effect/ui-native/Native";
import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import { app as colors } from "@gloups/ui/tokens";
import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import { Locator, TestHost } from "effect/ui/testing";
import { afterEach } from "vitest";

import { CHOICE_KEY } from "../src/i18n/choice.ts";
import { app, phone, sheets, topSheet } from "./app-on-phone.ts";
import { labelled, withProp } from "./kit/bench.ts";

const windows: Native.Color[] = [];

afterEach(() => {
  windows.length = 0;
});

for (const os of ["ios", "android"] as const) {
  layer(phone({ os, windows }), { buildPerTest: true })(os, (it) => {
    it.effect("speaks the phone's language", () =>
      Effect.gen(function* () {
        const { play } = yield* app;
        yield* play.expect(labelled("Ajouter un repas")).toExist();
        yield* play.expect(withProp("title")("Réglages")).toExist();
      })
    );

    it.effect("speaks the language that was chosen before", () =>
      Effect.gen(function* () {
        const store = yield* KeyValueStore.KeyValueStore;
        yield* store.set(CHOICE_KEY, "en");
        const { play } = yield* app;
        yield* play.expect(labelled("Add a meal")).toExist();
      })
    );

    it.effect(
      "takes the phone's colours from the first screen, and follows",
      () =>
        Effect.gen(function* () {
          const device = yield* TestDevice.TestDevice;
          device.setColorScheme("dark");
          const { play } = yield* app;
          const ground = () =>
            play.root.get(Locator.tag("rnsContent")).props?.["backgroundColor"];

          const before = ground();
          device.setColorScheme("light");
          yield* TestHost.settle;

          expect([before, ground()]).toStrictEqual([
            colors.dark.background,
            colors.light.background,
          ]);
          expect(windows).toStrictEqual([
            colors.dark.background,
            colors.light.background,
          ]);
          expect(device.log()).toContainEqual(
            expect.objectContaining({ style: "light-content" })
          );
        })
    );

    it.effect("opens a link as its sheet, and closes it as native did", () =>
      Effect.gen(function* () {
        const { open, play } = yield* app;
        yield* open("week");
        yield* open("courses");
        yield* play.expect(sheets).toHaveCount(2);

        // Native closed both at once.
        yield* play.fire(topSheet, "dismissed", { dismissCount: 2 });

        yield* play.expect(sheets).toHaveCount(0);
        yield* play.expect(labelled("Ajouter un repas")).toExist();
      })
    );

    it.effect("opens the camera from the bar, over everything", () =>
      Effect.gen(function* () {
        const { play } = yield* app;
        yield* play.fire(labelled("Ajouter un repas"), "press", { x: 0, y: 0 });
        yield* play
          .expect(withProp("stackPresentation")("fullScreenModal"))
          .toExist();
      })
    );

    it.effect("keeps the tab native chose, with its count", () =>
      Effect.gen(function* () {
        const { play } = yield* app;
        const tabs = Locator.tag("rnsTabs");
        yield* play.fire(tabs, "tabSelected", {
          provenance: 3,
          selectedScreenKey: "progress",
        });

        expect(play.root.get(tabs).props?.["navStateRequest"]).toStrictEqual({
          baseProvenance: 3,
          selectedScreenKey: "progress",
        });
      })
    );
  });
}
