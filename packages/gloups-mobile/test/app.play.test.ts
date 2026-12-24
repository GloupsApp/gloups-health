import type * as Native from "@effect/ui-native/Native";
import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import { app as colors } from "@gloups/ui/tokens";
import * as Arr from "effect/Array";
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

    it.effect("only comes forward for a link to the tabs", () =>
      Effect.gen(function* () {
        const { open, play } = yield* app;
        yield* open("week");
        yield* open("");

        yield* play.expect(sheets).toHaveCount(1);
        yield* play.expect(Locator.tag("rnsTabs")).toHaveCount(1);
      })
    );

    it.effect("opens a day over another, each with its own page", () =>
      Effect.gen(function* () {
        const { open, play } = yield* app;
        // The clock of a test starts in 1970, and no day to come opens.
        yield* open("day/1969-12-30");
        yield* open("day/1969-12-31");

        yield* play.expect(sheets).toHaveCount(2);
        yield* play.fire(topSheet, "dismissed", { dismissCount: 1 });
        yield* play.expect(sheets).toHaveCount(1);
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

  layer(phone({ link: "gloups://week", os }), { buildPerTest: true })(
    `${os}, started by a link`,
    (it) => {
      it.effect("opens it over the tabs, which are there once it closes", () =>
        Effect.gen(function* () {
          const { play } = yield* app;
          yield* play.expect(sheets).toHaveCount(1);
          yield* play.fire(topSheet, "dismissed", { dismissCount: 1 });

          yield* play.expect(sheets).toHaveCount(0);
          yield* play.expect(labelled("Ajouter un repas")).toExist();
        })
      );
    }
  );
}

layer(phone({ os: "android" }), { buildPerTest: true })(
  "Android's Back",
  (it) => {
    const shell = Effect.gen(function* () {
      const { device, open, play } = yield* app;
      const tabs = Locator.tag("rnsTabs");
      yield* play.fire(tabs, "tabSelected", {
        provenance: 3,
        selectedScreenKey: "settings",
      });

      return {
        back: Effect.andThen(Effect.sync(device.pressBack), TestHost.settle),
        left: () => Arr.some(device.log(), ({ _tag }) => _tag === "Exit"),
        open,
        play,
        request: () => play.root.get(tabs).props?.["navStateRequest"],
      };
    });

    it.effect("goes to the first tab, and leaves the app from there", () =>
      Effect.gen(function* () {
        const { back, left, request } = yield* shell;
        yield* back;
        const first = [request(), left()];
        yield* back;

        expect(first).toStrictEqual([
          { baseProvenance: 3, selectedScreenKey: "today" },
          false,
        ]);
        expect(left()).toBe(true);
      })
    );

    it.effect("closes an open sheet, and keeps the tab under it", () =>
      Effect.gen(function* () {
        const { back, left, open, play, request } = yield* shell;
        yield* open("week");
        yield* back;

        yield* play.expect(sheets).toHaveCount(0);
        expect([request(), left()]).toStrictEqual([
          { baseProvenance: 3, selectedScreenKey: "settings" },
          false,
        ]);
      })
    );
  }
);
