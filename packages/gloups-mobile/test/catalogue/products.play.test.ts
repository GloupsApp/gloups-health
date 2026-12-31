import { expect, layer } from "@effect/vitest";
import { settled } from "@gloups/domain/testing/turns";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { Locator } from "effect/ui/testing";

import { AppRoute } from "../../src/routes.ts";
import { labelled } from "../kit/bench.ts";
import { aislePhone, makeAisle, press, skyr, soon } from "./aisle.ts";
import { ham } from "./build-catalogue.ts";
import { FRENCH } from "./shelf.ts";

const words = Locator.text;
const names = AppRoute.Products();

const type = Effect.fnUntraced(function* (
  { play }: Pick<Effect.Success<ReturnType<Aisle["open"]>>, "play">,
  value: string
) {
  yield* play.fire(Locator.tag("input"), "input", { value });
  yield* TestClock.adjust("300 millis");
});
type Aisle = Effect.Success<ReturnType<typeof makeAisle>>;

layer(aislePhone, { buildPerTest: true })("a search by name", (it) => {
  it.effect("joins the products of the server to those of the phone", () =>
    Effect.gen(function* () {
      const { open, shelf, shop } = yield* makeAisle();
      yield* shelf.holdFrench({ rows: [ham] });
      shop.products.push(
        { ...skyr, barcode: ham.barcode, name: "Jambon cuit (server)" },
        { ...skyr, barcode: "3033710065981", name: "Jambon cru" }
      );
      const shown = yield* open(names);
      yield* type(shown, "jambon");

      yield* soon(shown.play.expect(words("2 results")).toExist());
      yield* shown.play.expect(labelled("View Jambon cuit")).toExist();
      yield* shown.play.expect(labelled("View Jambon cru")).toExist();
      yield* shown.play
        .expect(words("Synthetic Farm · 110\u00A0cal per 100\u00A0g"))
        .toExist();

      yield* press(shown.play)("View Jambon cru");
      yield* shown.play.expect(Locator.testId("/products")).toBeAbsent();
      yield* shown.play
        .expect(Locator.testId("/product?barcode=3033710065981"))
        .toExist();
    })
  );

  it.effect("asks nobody when the phone has enough", () =>
    Effect.gen(function* () {
      const { open, phone, shelf, shop } = yield* makeAisle();
      shop.products.push({ ...skyr, name: "Jambon cru" });
      yield* shelf.holdFrench({
        rows: Arr.map(Arr.range(0, 4), (at) => ({
          ...ham,
          barcode: `301762042200${at}`,
          name: `Jambon ${at}`,
        })),
      });
      const shown = yield* open(names);
      yield* type(shown, "jambon");

      yield* soon(shown.play.expect(words("5 results")).toExist());
      yield* shown.play.expect(labelled("View Jambon cru")).toBeAbsent();
      expect(phone.network.sent).not.toContain("SearchProducts");
    })
  );

  it.effect("starts at two letters", () =>
    Effect.gen(function* () {
      const { open } = yield* makeAisle();
      const shown = yield* open(names);
      yield* type(shown, "s");
      yield* shown.play.expect(Locator.tag("activityIndicator")).toBeAbsent();
      yield* type(shown, "sk");
      yield* soon(shown.play.expect(words("1 result")).toExist());
      yield* type(shown, "");
      yield* shown.play.expect(words("1 result")).toBeAbsent();
    })
  );

  it.effect("tells nothing found from nobody there", () =>
    Effect.gen(function* () {
      const { open, phone } = yield* makeAisle();
      const shown = yield* open(names);
      yield* type(shown, "quinoa");
      yield* soon(shown.play.expect(words(/^Nothing by that name/u)).toExist());

      phone.network.up = false;
      yield* type(shown, "skyr");
      yield* soon(
        shown.play.expect(words(/^The search didn’t respond/u)).toExist()
      );
      yield* shown.play.expect(words(/^Nothing by that name/u)).toBeAbsent();
    })
  );

  it.effect("shows what the phone has when nobody is there", () =>
    Effect.gen(function* () {
      const { open, phone, shelf } = yield* makeAisle();
      yield* shelf.holdFrench({ rows: [ham] });
      phone.network.up = false;
      const shown = yield* open(names);
      yield* type(shown, "jambon");

      yield* soon(shown.play.expect(words("1 result")).toExist());
      yield* shown.play
        .expect(words(/^The search didn’t respond/u))
        .toBeAbsent();
    })
  );

  it.effect("says when the catalogue on the phone is out of date", () =>
    Effect.gen(function* () {
      const { open, shelf, shop } = yield* makeAisle();
      yield* shelf.holdFrench({ rows: [ham] });
      const manifest = {
        bytes: 1,
        country: "fr" as const,
        delta: null,
        products: 1,
        version: FRENCH,
      };
      shop.manifest = () => manifest;
      const current = yield* open(names);
      yield* settled;
      yield* current.play.expect(labelled("Update the catalog")).toBeAbsent();

      shop.manifest = () => ({ ...manifest, version: "2026-12-01T00:00:00Z" });
      yield* press(current.play)("Close");
      yield* current.go(names);
      yield* soon(
        current.play.expect(labelled("Update the catalog")).toExist()
      );
    })
  );
});
