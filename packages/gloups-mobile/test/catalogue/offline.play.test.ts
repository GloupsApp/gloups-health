import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import type { OfflineManifest } from "@gloups/domain/Catalogue.external";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import { Locator, TestHost } from "effect/ui/testing";

import { AppRoute } from "../../src/routes.ts";
import { labelled } from "../kit/bench.ts";
import { aislePhone, makeAisle, press, soon } from "./aisle.ts";
import { ham, spread } from "./build-catalogue.ts";
import { answers } from "./shelf.ts";

const words = Locator.text;
const french: OfflineManifest = {
  bytes: 42 * 1024 * 1024,
  country: "fr",
  delta: null,
  plainBytes: 1000,
  products: 869_803,
  version: "2026-12-01T12:00:00.000Z",
};
const toggle = Locator.tag("switch");
const updated = labelled("Update · December 1");

/** The page, on a phone of France whose server has both countries. */
const page = Effect.fnUntraced(function* (holds: boolean) {
  const aisle = yield* makeAisle();
  aisle.shop.manifest = (country) =>
    country === "fr"
      ? french
      : { ...french, bytes: 40 * 1024 * 1024, country: "us", products: 812 };

  if (holds) {
    yield* aisle.shelf.holdFrench({ rows: [ham, spread] });
  }

  const whole = yield* aisle.shelf.packed({ rows: [ham] });
  aisle.shelf.server.file = () => whole;
  const shown = yield* aisle.open(AppRoute.Offline());

  return { ...aisle, ...shown };
});

const answer = Effect.fnUntraced(function* (button: string) {
  const device = yield* TestDevice.TestDevice;
  device.answerAlert(button);
  yield* TestHost.settle;
});

layer(aislePhone, { buildPerTest: true })(
  "the settings of the offline scanner",
  (it) => {
    it.effect("bring a catalogue, and tell how far it is", () =>
      Effect.gen(function* () {
        const { go, play, shelf } = yield* page(false);
        yield* soon(play.expect(words("869,803 products, 42 MB")).toExist());
        const arrived = yield* Deferred.make<void>();
        shelf.server.pieces = [420];
        shelf.server.until = Deferred.await(arrived);
        yield* play.fire(toggle, "change", { checked: true });
        yield* soon(play.expect(words("Downloading 42%")).toExist());

        // It goes on while the sheet is closed.
        yield* press(play)("OK");
        yield* play.expect(Locator.testId("/settings/offline")).toBeAbsent();
        yield* go(AppRoute.Offline());
        yield* play.expect(words("Downloading 42%")).toExist();
        expect(play.root.get(toggle).props).toMatchObject({
          disabled: true,
          value: true,
        });
        yield* Deferred.succeed(arrived, undefined);
        yield* soon(
          play.expect(words("869,803 products, added December 1")).toExist()
        );
        yield* shelf.has("catalog-fr.db").pipe(answers(true));
      })
    );

    it.effect("say when it did not arrive", () =>
      Effect.gen(function* () {
        const { play, shelf } = yield* page(true);
        shelf.server.file = () => "cut";
        yield* soon(play.expect(updated).toExist());
        yield* press(play)("Update · December 1");

        yield* soon(
          play.expect(words(/^The download didn’t finish/u)).toExist()
        );
        yield* play.expect(words("2 products, added September 10")).toExist();
      })
    );

    it.effect("take the catalogue off after a yes, network or not", () =>
      Effect.gen(function* () {
        const { phone, play, shelf } = yield* page(true);
        phone.network.up = false;
        yield* soon(
          play.expect(words("2 products, added September 10")).toExist()
        );
        yield* play.fire(toggle, "change", { checked: false });
        yield* answer("Cancel");
        yield* shelf.has("catalog-fr.db").pipe(answers(true));
        yield* play.fire(toggle, "change", { checked: false });
        yield* answer("Delete");

        yield* soon(
          Effect.sync(() => {
            expect(play.root.get(toggle).props).toMatchObject({ value: false });
          })
        );
        yield* shelf.has("catalog-fr.db").pipe(answers(false));
      })
    );

    it.effect("only change what the switch brings while there is none", () =>
      Effect.gen(function* () {
        const { play, shelf } = yield* page(false);
        yield* soon(play.expect(words("France catalog")).toExist());
        yield* press(play)("United States");

        yield* play.expect(words("United States catalog")).toExist();
        yield* soon(play.expect(words("812 products, 40 MB")).toExist());
        expect(shelf.asked).toStrictEqual([]);
      })
    );

    it.effect("say what another country weighs before it replaces one", () =>
      Effect.gen(function* () {
        const device = yield* TestDevice.TestDevice;
        const { play, shelf } = yield* page(true);
        yield* soon(play.expect(updated).toExist());
        yield* press(play)("United States");
        yield* soon(
          Effect.sync(() => {
            expect(device.log()).toContainEqual(
              expect.objectContaining({
                message: "40 MB to download. It replaces the France catalog.",
              })
            );
          })
        );
        yield* answer("Cancel");
        yield* play.expect(words("France catalog")).toExist();
        expect(shelf.asked).toStrictEqual([]);

        yield* press(play)("United States");
        yield* soon(answer("Download"));
        yield* soon(
          play.expect(words("812 products, added December 1")).toExist()
        );
        yield* play.expect(words("United States catalog")).toExist();
      })
    );

    it.effect("say when another country has no catalogue yet", () =>
      Effect.gen(function* () {
        const device = yield* TestDevice.TestDevice;
        const { play, shop } = yield* page(true);
        yield* soon(play.expect(updated).toExist());
        shop.manifest = () => null;
        yield* press(play)("United States");

        yield* soon(
          Effect.sync(() => {
            expect(device.log()).toContainEqual(
              expect.objectContaining({
                title:
                  "The United States catalog isn’t ready yet. Try again later.",
              })
            );
          })
        );
        yield* play.expect(words("France catalog")).toExist();
      })
    );
  }
);
