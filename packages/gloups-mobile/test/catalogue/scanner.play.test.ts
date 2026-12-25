import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";
import * as TestClock from "effect/testing/TestClock";
import { Locator } from "effect/ui/testing";

import { AppRoute } from "../../src/routes.ts";
import { labelled } from "../kit/bench.ts";
import {
  aislePhone,
  aislePhoneOn,
  makeAisle,
  press,
  skyr,
  soon,
} from "./aisle.ts";
import { ham } from "./build-catalogue.ts";
import { resembles } from "./shelf.ts";

const words = Locator.text;
const camera = Locator.tag("expo:ExpoCamera");
const scanner = AppRoute.Scanner({ search: {} });
const shopping = AppRoute.Scanner({ search: { mode: "shop" } });

/** A product nobody gave a grade. */
const unrated: typeof ham = {
  ...ham,
  barcode: "3017620422027",
  grade: null,
  name: "Sel fin",
};

/** The scanner, with what the camera sees. */
const scanning = Effect.fnUntraced(function* (route: AppRoute = scanner) {
  const aisle = yield* makeAisle();
  yield* aisle.shelf.holdFrench({ rows: [ham, unrated] });
  const shown = yield* aisle.open(route);
  yield* soon(shown.play.expect(camera).toExist());

  return {
    ...aisle,
    ...shown,
    see: (data: string) => shown.play.fire(camera, "barcodeScanned", { data }),
  };
});

layer(aislePhone, { buildPerTest: true })("the scanner", (it) => {
  it.effect("drops what it reads on the pile, and goes on", () =>
    Effect.gen(function* () {
      const { play, played, see } = yield* scanning();
      yield* play.expect(words("Aim at the barcode, keep going")).toExist();

      yield* see(ham.barcode);
      yield* soon(play.expect(words("1 product")).toExist());
      yield* see(skyr.barcode);
      yield* soon(play.expect(words("2 products")).toExist());

      // The same jar, still in frame, and once more a minute later.
      yield* see(ham.barcode);
      yield* TestClock.adjust("1 minute");
      yield* see(ham.barcode);
      yield* play.expect(words("2 products")).toExist();
      expect(played).toStrictEqual(["success", "success"]);
      yield* play.expect(camera).toExist();
    })
  );

  it.effect("says once that nobody knows a code, however long it is seen", () =>
    Effect.gen(function* () {
      const { play, played, see } = yield* scanning();
      const unknown = "3033710065999";
      yield* see(unknown);
      yield* see(unknown);
      yield* soon(
        play.expect(words("This code isn’t in the database")).toExist()
      );
      yield* see(unknown);
      expect(played).toStrictEqual(["warning"]);

      yield* TestClock.adjust("2500 millis");
      yield* play.expect(words("Aim at the barcode, keep going")).toExist();
      yield* TestClock.adjust("1500 millis");
      yield* see(unknown);
      yield* soon(
        Effect.sync(() => {
          expect(played).toStrictEqual(["warning", "warning"]);
        })
      );
    })
  );

  it.effect("tells a bad connection from an unknown code", () =>
    Effect.gen(function* () {
      const { play, see, shop } = yield* scanning();
      shop.away = true;
      yield* see(skyr.barcode);

      yield* soon(play.expect(words("Spotty connection, try again")).toExist());
    })
  );

  it.effect("reads nothing behind another screen, and goes on after it", () =>
    Effect.gen(function* () {
      const { play, see } = yield* scanning();
      yield* see(ham.barcode);
      yield* soon(play.expect(words("1 product")).toExist());
      yield* press(play)("Compare the scanned products");

      yield* play.expect(Locator.testId("/session")).toExist();
      yield* play.expect(camera).toBeAbsent();
      yield* press(play)("Scan more");
      yield* play.expect(Locator.testId("/session")).toBeAbsent();
      yield* play.expect(camera).toHaveCount(1);
    })
  );

  it.effect("takes a code typed by hand, digits alone", () =>
    Effect.gen(function* () {
      const { camera: allowed, open } = yield* makeAisle();
      Object.assign(allowed, { answer: false, granted: false });
      const { play } = yield* open(scanner);
      yield* soon(play.expect(labelled("Type the code")).toExist());
      yield* press(play)("Type the code");
      const input = Locator.tag("input");
      yield* play.fire(input, "input", { value: "3 033-710" });
      expect(play.root.get(input).props).toMatchObject({ value: "3033710" });
      expect(play.root.get(labelled("Search")).props).toMatchObject({
        accessibilityState: { disabled: true },
      });

      yield* play.fire(input, "input", { value: `${skyr.barcode}99999` });
      expect(play.root.get(input).props).toMatchObject({
        value: `${skyr.barcode}9`,
      });
      yield* play.fire(input, "input", { value: skyr.barcode });
      yield* press(play)("Search");

      // In place of the scanner: a sheet cannot open over it.
      yield* play.expect(Locator.testId("/scanner")).toBeAbsent();
      yield* soon(play.expect(words("Plain skyr")).toExist());
    })
  );
});

layer(aislePhoneOn("android"), { buildPerTest: true })(
  "the scanner, on Android",
  (it) => {
    it.effect("leaves the typing of a code with the system's Back", () =>
      Effect.gen(function* () {
        const { camera: allowed, device, open } = yield* makeAisle();
        Object.assign(allowed, { answer: false, granted: false });
        const { play } = yield* open(scanner);
        yield* soon(play.expect(labelled("Type the code")).toExist());
        yield* press(play)("Type the code");
        yield* play.expect(labelled("Back to the camera")).toExist();

        device.pressBack();
        yield* soon(play.expect(labelled("Back to the camera")).toBeAbsent());
        yield* play.expect(labelled("Type the code")).toExist();
      })
    );

    it.effect("goes on asking for the camera while the system does", () =>
      Effect.gen(function* () {
        const { camera: allowed, device, open } = yield* makeAisle();
        const goes = (state: "active" | "background") =>
          Effect.sync(() => {
            device.setAppState(state);
          }).pipe(Effect.delay("1 millis"));
        // Closed with no answer once, which Android calls "blocked".
        Object.assign(allowed, {
          answer: false,
          canAskAgain: false,
          granted: false,
          shows: Effect.andThen(goes("background"), goes("active")),
        });
        const { play } = yield* open(scanner);
        yield* soon(play.expect(labelled("Continue")).toExist());
        yield* play.expect(labelled("Open settings")).toBeAbsent();

        // Refused for good, no question comes any more.
        allowed.shows = Effect.void;
        yield* press(play)("Continue");
        yield* soon(play.expect(labelled("Open settings")).toExist());
      })
    );
  }
);

layer(aislePhone, { buildPerTest: true })("a camera not allowed", (it) => {
  it.effect("is asked for by the system at once, and shows once allowed", () =>
    Effect.gen(function* () {
      const { camera: allowed, open } = yield* makeAisle();
      Object.assign(allowed, { answer: true, granted: false });
      const { play } = yield* open(scanner);
      yield* soon(play.expect(camera).toExist());
      expect(allowed.asked).toBe(1);
    })
  );

  it.effect("is asked for again from a press, where the system still can", () =>
    Effect.gen(function* () {
      const { camera: allowed, open } = yield* makeAisle();
      Object.assign(allowed, { answer: false, granted: false });
      const { play } = yield* open(scanner);
      yield* soon(play.expect(words("The camera is off for Gloups")).toExist());
      yield* play.expect(camera).toBeAbsent();
      expect(allowed.asked).toBe(1);

      allowed.answer = true;
      yield* press(play)("Continue");
      yield* soon(play.expect(camera).toExist());
    })
  );

  it.effect("is for the settings to change once refused", () =>
    Effect.gen(function* () {
      const device = yield* TestDevice.TestDevice;
      const { camera: allowed, open } = yield* makeAisle();
      Object.assign(allowed, {
        answer: false,
        canAskAgain: false,
        granted: false,
      });
      const { play } = yield* open(scanner);
      yield* soon(play.expect(labelled("Open settings")).toExist());
      yield* press(play)("Open settings");
      expect(device.log()).toContainEqual(
        expect.objectContaining({ _tag: "OpenSettings" })
      );

      device.setAppState("background");
      allowed.granted = true;
      device.setAppState("active");
      yield* soon(play.expect(camera).toExist());
    })
  );
});

layer(aislePhone, { buildPerTest: true })("the scanner in a shop", (it) => {
  it.effect("adds what the list lacks, then ticks the line it answers", () =>
    Effect.gen(function* () {
      const { list, play, see } = yield* scanning(shopping);
      yield* play
        .expect(words("Scan in the aisle, check off as you go"))
        .toExist();
      yield* see(skyr.barcode);
      yield* soon(play.expect(words("Not on your list")).toExist());

      // The second press comes before the line is on the list.
      const add = play.root.get(labelled("Add to the list"));
      add.fire("press", { x: 0, y: 0 });
      add.fire("press", { x: 0, y: 0 });
      yield* soon(play.expect(words("Added to your list")).toExist());
      yield* soon(play.expect(words("On your list: Plain skyr")).toExist());
      yield* play.expect(words("1 of 1 left to get")).toExist();

      yield* press(play)("Check off the list");
      yield* soon(play.expect(words("Checked off")).toExist());
      yield* soon(play.expect(words("0 of 1 left to get")).toExist());
      yield* list.pipe(
        resembles({ items: [{ checked: true, name: "Plain skyr" }] })
      );
    })
  );

  it.effect("works with no network, from the catalogue on the phone", () =>
    Effect.gen(function* () {
      const { phone, play, see, shop } = yield* scanning(shopping);
      phone.network.up = false;
      shop.away = true;
      yield* see(ham.barcode);
      yield* soon(play.expect(words("Jambon cuit")).toExist());
      yield* press(play)("Add to the list");

      yield* soon(play.expect(words("On your list: Jambon cuit")).toExist());
    })
  );
});

layer(aislePhone, { buildPerTest: true })("the products compared", (it) => {
  it.effect("are ranked by their mark, and cleared at once", () =>
    Effect.gen(function* () {
      const { play, see } = yield* scanning();
      yield* see(unrated.barcode);
      yield* soon(play.expect(words("1 product")).toExist());
      yield* see(ham.barcode);
      yield* soon(play.expect(words("2 products")).toExist());
      yield* see(skyr.barcode);
      yield* soon(play.expect(words("3 products")).toExist());
      yield* press(play)("Compare the scanned products");

      const labels = Arr.filter(
        Arr.map(
          Locator.elements(play.root.get(Locator.testId("/session"))),
          ({ props }) => props?.["accessibilityLabel"]
        ),
        (label) => Str.startsWith("View")(String(label))
      );
      expect(labels).toStrictEqual([
        "View Plain skyr",
        "View Jambon cuit",
        "View Sel fin",
      ]);
      yield* play
        .expect(words(/^The best of the bunch is Plain skyr, excellent at 90/u))
        .toExist();

      yield* press(play)("Clear the session");
      yield* play.expect(Locator.testId("/session")).toBeAbsent();
      yield* play.expect(labelled("Compare the scanned products")).toBeAbsent();
    })
  );

  it.effect("lead to the scanner from the tabs too", () =>
    Effect.gen(function* () {
      const { open } = yield* makeAisle();
      const { play } = yield* open(AppRoute.Session());
      yield* press(play)("Scan more");

      yield* play.expect(Locator.testId("/session")).toBeAbsent();
      yield* play.expect(Locator.testId("/scanner")).toHaveCount(1);
    })
  );
});
