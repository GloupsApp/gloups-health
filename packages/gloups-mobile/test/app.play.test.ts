import type * as Native from "@effect/ui-native/Native";
import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import { CurrentPerson } from "@gloups/domain/CurrentPerson.context";
import { Day } from "@gloups/domain/Day/Day.aggregate";
import { app as colors } from "@gloups/ui/tokens";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as TestClock from "effect/testing/TestClock";
import { Locator, TestHost } from "effect/ui/testing";
import { afterEach, vi } from "vitest";

import { CHOICE_KEY } from "../src/i18n/choice.ts";
import { app, phone, sam, samsHome, sheets, topSheet } from "./app-on-phone.ts";
import { labelled, withProp } from "./kit/bench.ts";
import { said, using } from "./session/person.ts";
import { date, logged } from "./sync/journal.ts";

const windows: Native.Color[] = [];
const allowed = () => Promise.resolve({ canAskAgain: true, granted: true });

afterEach(() => {
  windows.length = 0;
  vi.unstubAllGlobals();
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

/** The page is drawn before the journal is open, as on a phone. */
const slowToOpen = () => ({
  ...samsHome(),
  opens: Effect.sleep("20 millis").pipe(TestClock.withLive),
});

layer(phone({ home: slowToOpen, link: "gloups://log?q=soup", os: "ios" }), {
  buildPerTest: true,
})("a link to a meal to describe, that started the app", (it) => {
  it.effect("opens it with its words, which nobody sent", () =>
    Effect.gen(function* () {
      const { finds } = yield* using;
      yield* finds(Locator.inside(topSheet, withProp("value")("soup")));
    })
  );
});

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

    it.effect("leaves the camera's question to be asked again", () =>
      Effect.gen(function* () {
        // What Android answers of a first question closed with no answer.
        const closed = { canAskAgain: false, granted: false, status: "denied" };
        const never = { ...closed, canAskAgain: true, status: "undetermined" };
        vi.stubGlobal("expo", {
          modules: {
            ExpoCamera: {
              getCameraPermissionsAsync: () => Promise.resolve(never),
              requestCameraPermissionsAsync: () => Promise.resolve(closed),
            },
          },
        });
        const { finds, open, play } = yield* using;
        yield* open("camera");
        yield* finds(labelled(said("common.continue")));
        yield* play.expect(labelled(said("common.openSettings"))).toBeAbsent();
      })
    );

    it.effect("closes the words over the camera, and keeps them", () =>
      Effect.gen(function* () {
        vi.stubGlobal("expo", {
          modules: { ExpoCamera: { getCameraPermissionsAsync: allowed } },
        });
        const { device, finds, open, play, press } = yield* using;
        const field = labelled(said("logging.log.inputLabel"));
        yield* open("camera");
        yield* press("logging.camera.describeLabel");
        yield* play.fire(field, "input", { value: "une soupe" });

        device.pressBack();
        yield* TestHost.settle;
        yield* play.expect(field).toBeAbsent();
        yield* press("logging.camera.describeLabel");
        yield* finds(field);
        expect(play.root.get(field).props?.["value"]).toBe("une soupe");
      })
    );

    it.effect("goes back to the meal from the sentence that corrects it", () =>
      Effect.gen(function* () {
        const days = yield* Day;
        yield* days
          .send(logged({ mealId: "m-1" }))
          .pipe(Effect.provideService(CurrentPerson, { personId: sam }));
        const { device, finds, open, play, press, sees } = yield* using;
        yield* open(`meal/m-1?date=${date}`);
        yield* press("logging.meal.more");
        yield* play.fire(
          Locator.text(said("logging.mealResult.correct")),
          "press",
          { x: 0, y: 0 }
        );
        yield* sees("logging.correctionSheet.intro");

        device.pressBack();
        yield* finds(labelled(said("logging.meal.more")));
        yield* play.expect(sheets).toHaveCount(1);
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
