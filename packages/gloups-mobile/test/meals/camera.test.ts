import { TestDevice } from "@effect/ui-native/testing";
import { expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Order from "effect/Order";
import * as Scope from "effect/Scope";
import * as Str from "effect/String";
import * as Component from "effect/ui/Component";
import { Locator, TestHost } from "effect/ui/testing";
import { afterEach, vi } from "vitest";

import { pictureOf } from "../../src/catalogue/product.ts";
import * as Files from "../../src/native/services/Files.ts";
import * as Photos from "../../src/native/services/Photos.ts";
import { CameraPage } from "../../src/pages/camera.ts";
import { AppRoute } from "../../src/routes.ts";
import { biscuits } from "../catalogue/held.ts";
import { labelled } from "../kit/bench.ts";
import { aMoment, eventually } from "../sync/journal.ts";
import {
  elsewhere,
  firstReading,
  type OnPhone,
  onPhone,
  open,
} from "./phone.ts";

const text = Locator.text;
const touch = { x: 0, y: 0 };
const camera = Locator.tag("expo:DepthCamera");
const photo = labelled("Photo to analyze");
/** A code nobody has. */
const UNKNOWN = "3033710065967";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** An iPhone whose camera answers this, and what its permission is. */
const allow = (
  permission: { granted: boolean; canAskAgain: boolean },
  ask = () => Promise.resolve(permission)
) => {
  vi.stubGlobal("expo", {
    modules: {
      DepthCamera: {
        ViewPrototypes: {
          DepthCamera: {
            takePicture: () =>
              Promise.resolve({
                depth: { distanceCm: 35, frameWidthCm: 42 },
                uri: "file:///cache/shot.jpg",
              }),
          },
        },
      },
      ExpoCamera: {
        getCameraPermissionsAsync: () => Promise.resolve(permission),
        requestCameraPermissionsAsync: ask,
      },
    },
  });
};
const granted = { canAskAgain: true, granted: true };

const page = (search: { readonly date?: string } = {}) =>
  open((h) => CameraPage(h, { props: search }));

it.effect("a plate is confirmed, sent with its measure, and watched", () =>
  onPhone(({ files, model, visited }) =>
    Effect.gen(function* () {
      allow(granted);
      files.set("file:///cache/shot.jpg", new Uint8Array([1]));
      const { play, press, props, shows } = yield* page();
      yield* shows(camera);
      yield* play.expect(text("3 analyses left today")).toExist();
      yield* press("Take the photo");
      yield* shows(photo);
      // Nothing is asked before the person says so.
      expect(model.asked).toStrictEqual([]);
      expect(props(labelled("Analyze the photo"))).toMatchObject({
        accessibilityHint: "3 left",
      });

      yield* play.fire(photo, "load", {
        source: { height: 3000, uri: "", width: 4000 },
      });
      expect(props(photo)).toMatchObject({ resizeMode: "contain" });
      yield* play.fire(labelled("Optional detail"), "input", {
        value: "  no sauce ",
      });
      yield* press("Analyze the photo");
      yield* eventually(
        Effect.sync(() => model.asked),
        ["photo: no sauce"]
      );
      const { aim, mealId } = yield* firstReading;
      expect(aim).toMatchObject({
        evidence: { depth: { distanceCm: 35, frameWidthCm: 42 } },
      });
      expect(visited).toStrictEqual([
        {
          instead: AppRoute.Log({ search: { date: undefined, meal: mealId } }),
        },
      ]);
    })
  )
);

it.effect("a plate leaves nothing in the cache once it is retaken", () =>
  onPhone(({ files }) =>
    Effect.gen(function* () {
      allow(granted);
      files.set("file:///cache/shot.jpg", new Uint8Array([1]));
      const { press, shows } = yield* page();
      yield* shows(camera);
      yield* press("Take the photo");
      yield* shows(photo);
      expect(files.has("file:///cache/shot.jpg")).toBe(true);
      yield* press("Retake the photo");
      yield* shows(camera);
      expect([...files.keys()]).toStrictEqual([]);
    })
  )
);

const SMALL = "file:///cache/small.jpg";

/** A plate just shot, whose small copy is written once `written` is done. */
const shooting = Effect.fnUntraced(function* (
  { files }: OnPhone,
  { kept, written }: Record<"kept" | "written", Deferred.Deferred<void>>
) {
  allow(granted);
  files.set("file:///cache/shot.jpg", new Uint8Array([1]));
  const phone = yield* Files.Files;
  const Page = CameraPage.pipe(
    Component.provide(
      Layer.merge(
        Layer.succeed(Files.Files, {
          ...phone,
          read: (uri) => Effect.andThen(Deferred.await(kept), phone.read(uri)),
        }),
        Layer.succeed(Photos.Photos, {
          pick: Effect.succeed(null),
          shrink: () =>
            Deferred.await(written).pipe(
              Effect.map(() => {
                files.set(SMALL, new Uint8Array([2]));

                return SMALL;
              })
            ),
        })
      )
    )
  );
  const drawn = yield* open((h) => Page(h, { props: {} }));
  yield* drawn.shows(camera);
  yield* drawn.press("Take the photo");
  yield* drawn.shows(photo);

  return drawn;
});

for (const isWritten of [true, false]) {
  it.effect(
    `a plate left by the system's Back stays nowhere, its copy ${isWritten ? "written" : "on its way"}`,
    () =>
      onPhone((on) =>
        Effect.gen(function* () {
          const kept = yield* Deferred.make<void>();
          const written = yield* Deferred.make<void>();
          const stay = yield* Scope.make();
          yield* shooting(on, { kept, written }).pipe(Scope.provide(stay));

          if (isWritten) {
            yield* Deferred.succeed(written, undefined);
            yield* eventually(
              Effect.sync(() => on.files.has(SMALL)),
              true
            );
          }

          const left = yield* Effect.forkChild(Scope.close(stay, Exit.void));
          yield* aMoment;
          yield* Deferred.succeed(written, undefined);
          yield* Fiber.join(left);
          yield* aMoment;
          expect([...on.files.keys()]).toStrictEqual([]);
        })
      )
  );
}

it.effect("a plate being sent is kept, though its page is left", () =>
  onPhone((on) =>
    Effect.gen(function* () {
      on.network.up = false;
      const kept = yield* Deferred.make<void>();
      const written = yield* Deferred.make<void>();
      yield* Deferred.succeed(written, undefined);
      const stay = yield* Scope.make();
      const { press } = yield* shooting(on, { kept, written }).pipe(
        Scope.provide(stay)
      );
      yield* eventually(
        Effect.sync(() => on.files.has(SMALL)),
        true
      );
      yield* TestHost.settle;
      yield* press("Analyze the photo");
      const left = yield* Effect.forkChild(Scope.close(stay, Exit.void));
      yield* aMoment;
      yield* Deferred.succeed(kept, undefined);
      // The page is gone, and what it began goes on as the phone settles.
      const folders = Effect.andThen(
        TestHost.settle,
        Effect.sync(() =>
          Arr.sort(
            Arr.map([...on.files.keys()], Str.replace(/[^/]+$/u, "")),
            Order.String
          )
        )
      );
      yield* eventually(folders, [
        "file:///cache/plates/",
        "file:///documents/pending/",
      ]);
      yield* Fiber.join(left);
    })
  )
);

it.effect(
  "a picture of the library goes the same way, and can be retaken",
  () =>
    onPhone(({ visited }) =>
      Effect.gen(function* () {
        allow(granted);
        const { play, press, shows } = yield* page();
        yield* shows(camera);
        yield* press("Pick a photo");
        yield* shows(photo);
        yield* press("Retake the photo");
        yield* play.expect(photo).toBeAbsent();
        yield* play.expect(camera).toExist();
        yield* press("Close");
        expect(visited).toStrictEqual(["back"]);
      })
    )
);

it.effect("a picture that cannot be stored says so, and stays", () =>
  onPhone(() =>
    Effect.gen(function* () {
      // Its file is gone.
      allow(granted);
      const { press, shows } = yield* page();
      yield* shows(camera);
      yield* press("Take the photo");
      yield* shows(photo);
      yield* press("Analyze the photo");
      yield* shows(
        text("Couldn’t prepare this photo. Retake it or pick another one.")
      );
      yield* shows(labelled("Retake the photo"));
    })
  )
);

it.effect("tells whether the plate is at a good distance", () =>
  onPhone(() =>
    Effect.gen(function* () {
      allow(granted);
      const { play, shows } = yield* page();
      yield* shows(text("Aim at your plate, at a slight angle"));
      for (const [distanceCm, says] of [
        [75, "Too far, come closer"],
        [12, "Too close, back up a little"],
        [40, "Good distance"],
      ] as const) {
        yield* play.fire(camera, "distance", { distanceCm });
        yield* play.expect(text(says)).toExist();
      }
    })
  )
);

it.effect("names a packet once, and not again once it is waved away", () =>
  onPhone(({ visited }) =>
    Effect.gen(function* () {
      allow(granted);
      const { play, press, shows } = yield* page();
      yield* shows(camera);
      const sees = (data: string) => play.fire(camera, "barcode", { data });

      yield* sees("not a barcode");
      yield* play.expect(text("Barcode detected")).toBeAbsent();
      yield* sees(UNKNOWN);
      yield* sees(UNKNOWN);
      // The catalogue of this server is empty.
      yield* shows(text("This code isn’t in the database"));
      yield* play.expect(text("Take a photo of it or describe it")).toExist();
      yield* play.expect(labelled("See the product page")).toBeAbsent();
      yield* press("Ignore this barcode");
      yield* sees(UNKNOWN);
      yield* play
        .expect(text("Aim at your plate, at a slight angle"))
        .toExist();
      expect(visited).toStrictEqual([]);
    })
  )
);

it.effect("names a packet of the phone's own catalogue with no network", () =>
  onPhone(({ network, visited }) =>
    Effect.gen(function* () {
      allow(granted);
      network.up = false;
      const { play, press, props, shows } = yield* page();
      yield* shows(camera);
      yield* play.fire(camera, "barcode", { data: biscuits.barcode });
      yield* shows(text("Oat biscuits"));
      yield* play
        .expect(text("Synthetic Biscuits · 450\u00A0cal / 100\u00A0g"))
        .toExist();
      expect(props(Locator.tag("image"))["source"]).toStrictEqual({
        uri: pictureOf(biscuits),
      });
      yield* press("See the product page for Oat biscuits");
      expect(visited).toStrictEqual([
        AppRoute.Product({ search: { barcode: biscuits.barcode } }),
      ]);
    })
  )
);

it.effect("writing keeps its letters while the drawer is closed", () =>
  onPhone(({ visited }) =>
    Effect.gen(function* () {
      allow(granted);
      const device = yield* TestDevice.TestDevice;
      const field = labelled("What you ate");
      const { play, press, props, shows } = yield* page();
      yield* shows(camera);
      yield* press("Describe the meal");
      device.showKeyboard(300);
      yield* play.fire(field, "input", { value: "a bowl of rice" });
      yield* play.fire(text("Cancel"), "press", touch);
      yield* play.expect(field).toBeAbsent();
      yield* press("Describe the meal");
      expect(props(field)).toMatchObject({ value: "a bowl of rice" });
      yield* press("Analyze this meal");
      yield* play.fire(text("Log by hand"), "press", touch);
      expect(visited).toStrictEqual([
        {
          instead: AppRoute.Log({ search: { date: undefined } }),
        },
        {
          instead: AppRoute.Manual({
            search: { date: undefined, q: "a bowl of rice" },
          }),
        },
      ]);
    })
  )
);

it.effect("a usual meal is logged from the panel over the camera", () =>
  onPhone(({ visited }) =>
    Effect.gen(function* () {
      allow(granted);
      const { press, shows } = yield* page();
      yield* shows(camera);
      yield* press("Show your favorites and usuals");
      yield* shows(text(/^Meals you log often show up here/u));
      yield* elsewhere({ mealId: "m-1", title: "Porridge" });
      yield* elsewhere({ mealId: "m-2", title: "Porridge" });
      yield* shows(labelled("Log Porridge again"));
      yield* press("Log Porridge again");
      yield* shows(text("Added to lunch, 130\u00A0cal"));
      expect(visited).toStrictEqual(["back"]);
    })
  )
);

it.effect("a past day keeps to the photo and the words", () =>
  onPhone(({ visited }) =>
    Effect.gen(function* () {
      allow(granted);
      const { play, press, shows } = yield* page({ date: "2026-12-19" });
      yield* shows(camera);
      yield* play.expect(text("Usuals")).toBeAbsent();
      yield* play.fire(camera, "barcode", { data: UNKNOWN });
      yield* play.expect(text("Barcode detected")).toBeAbsent();
      yield* press("Describe the meal");
      yield* play.fire(labelled("What you ate"), "input", { value: "soup" });
      yield* press("Analyze this meal");
      expect(visited).toStrictEqual([
        {
          instead: AppRoute.Log({ search: { date: "2026-12-19" } }),
        },
      ]);
    })
  )
);

it.effect("the send key of the keyboard sends what was written", () =>
  onPhone(({ visited }) =>
    Effect.gen(function* () {
      allow(granted);
      const { play, press } = yield* page();
      const field = labelled("What you ate");
      yield* press("Describe the meal");
      yield* play.fire(field, "input", { value: "a" });
      yield* play.fire(field, "submit", { text: "a" });
      expect(visited).toStrictEqual([]);
      yield* play.fire(field, "input", { value: "soup" });
      yield* play.fire(field, "submit", { text: "soup" });
      expect(visited).toStrictEqual([
        { instead: AppRoute.Log({ search: { date: undefined } }) },
      ]);
    })
  )
);

it.effect(
  "a first visit has the system ask at once, with no word of ours",
  () =>
    onPhone(() =>
      Effect.gen(function* () {
        const answer = yield* Deferred.make<typeof granted>();
        const context = yield* Effect.context<never>();
        const run = Effect.runPromiseWith(context);
        let asked = 0;
        allow({ canAskAgain: true, granted: false }, () => {
          asked += 1;

          return answer.pipe(Deferred.await, run);
        });
        const { play, shows } = yield* page();
        yield* shows(Locator.tag("activityIndicator"));
        yield* TestHost.settle;
        expect(asked).toBe(1);
        yield* play.expect(Locator.tag("text")).toBeAbsent();
        // The view of an iPhone does not start when it is allowed afterwards.
        yield* play.expect(camera).toBeAbsent();

        yield* Deferred.succeed(answer, granted);
        yield* shows(camera);
        expect(asked).toBe(1);
      })
    )
);

it.effect("refused once on Android, it asks again from a press alone", () =>
  onPhone(() =>
    Effect.gen(function* () {
      let asked = 0;
      let answer = { canAskAgain: true, granted: false };
      allow({ canAskAgain: true, granted: false }, () => {
        asked += 1;

        return Promise.resolve(answer);
      });
      const device = yield* TestDevice.TestDevice;
      const { press, shows } = yield* page();
      yield* shows(text("The camera is off for Gloups"));

      // The system's question brings the app back to the front.
      device.setAppState("background");
      yield* TestHost.settle;
      device.setAppState("active");
      yield* TestHost.settle;
      expect(asked).toBe(1);

      answer = granted;
      yield* press("Continue");
      yield* shows(camera);
      expect(asked).toBe(2);
    })
  )
);

it.effect("a block the phone no longer holds is asked past, on a visit", () =>
  onPhone(() =>
    Effect.gen(function* () {
      // Android keeps "blocked" until the next question, whatever was picked
      // in the settings since.
      let asked = 0;
      allow({ canAskAgain: false, granted: false }, () => {
        asked += 1;

        return Promise.resolve(granted);
      });
      const { shows } = yield* page();
      yield* shows(camera);
      expect(asked).toBe(1);
    })
  )
);

it.effect("refused for good, only the system's settings can allow it", () =>
  onPhone(({ visited }) =>
    Effect.gen(function* () {
      allow({ canAskAgain: false, granted: false });
      const device = yield* TestDevice.TestDevice;
      const { press, shows } = yield* page();
      yield* shows(labelled("Open settings"));
      yield* press("Open settings");
      expect(device.log()).toContainEqual({ _tag: "OpenSettings" });

      allow(granted);
      device.setAppState("background");
      yield* TestHost.settle;
      device.setAppState("active");
      yield* shows(camera);
      expect(visited).toStrictEqual([]);
    })
  )
);
