import { expect, layer } from "@effect/vitest";
import { photoKey } from "@gloups/client/photos";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";

import { AppRoute } from "../../src/routes.ts";
import { labelled } from "../kit/bench.ts";
import { monday } from "../sync/journal.ts";
import { aislePhone, makeAisle, press, skyr, soon } from "./aisle.ts";
import { ham } from "./build-catalogue.ts";
import { answers, resembles } from "./shelf.ts";

const page = (barcode: string) => AppRoute.Product({ search: { barcode } });
const words = Locator.text;
const screen = Locator.testId(`/product?barcode=${skyr.barcode}`);

/** The page of the skyr, once it is there. */
const opened = Effect.fnUntraced(function* (
  ...around: Parameters<typeof makeAisle>
) {
  const aisle = yield* makeAisle(...around);
  const shown = yield* aisle.open(page(skyr.barcode));
  yield* soon(shown.play.expect(words("Synthetic Dairy")).toExist());

  return { ...aisle, ...shown };
});

layer(aislePhone, { buildPerTest: true })("the page of a product", (it) => {
  it.effect("starts on the portion the packaging declares", () =>
    Effect.gen(function* () {
      const { play } = yield* opened();
      const pressed = press(play);

      yield* play.expect(words("For 150\u00A0g · 96\u00A0cal")).toExist();
      yield* play.expect(words("16.5\u00A0g")).toExist();
      yield* pressed("More");
      yield* play.expect(words("For 160\u00A0g · 102\u00A0cal")).toExist();
      yield* play.fire(Locator.inside(screen, words("100 g")), "press", {
        x: 0,
        y: 0,
      });
      yield* play.expect(words("For 100\u00A0g · 64\u00A0cal")).toExist();

      yield* Effect.forEach(Arr.range(1, 12), () => pressed("Less"), {
        concurrency: 1,
      });
      yield* play.expect(words("For 10\u00A0g · 6\u00A0cal")).toExist();
    })
  );

  it.effect("speaks the language of the person, figures included", () =>
    Effect.gen(function* () {
      const { play } = yield* opened({ language: "fr", locale: "fr-FR" });

      yield* play.expect(words("Skyr nature")).toExist();
      yield* play.expect(words("16,5\u00A0g")).toExist();
    })
  );

  it.effect("gives every reason for its mark, and opens the scale of one", () =>
    Effect.gen(function* () {
      const { play } = yield* opened();
      yield* play.expect(labelled("Score 90 out of 100, Excellent")).toExist();
      yield* play.expect(words("Upsides")).toExist();
      yield* press(play)("Salt, learn more");

      yield* play.expect(Locator.testId("/nutrient/salt")).toExist();
      yield* play
        .expect(
          labelled("0.1 grams per 100\u00A0g, Low. Marks at 0.3 and 1.5 g.")
        )
        .toExist();
      yield* play.expect(words(/UK FSA scale/u)).toExist();
      yield* play.expect(words(/^We do not know if/u)).toBeAbsent();

      const link = Locator.make("the link of the sheet", (root) =>
        Arr.flatMap(
          Locator.all(root, Locator.testId("/nutrient/salt")),
          (sheet) => Locator.all(sheet, labelled("Calculations and sources"))
        )
      );
      yield* play.fire(link, "press", { x: 0, y: 0 });
      yield* play.expect(Locator.testId("/sources")).toExist();
    })
  );

  it.effect("says under its mark where that comes from", () =>
    Effect.gen(function* () {
      const { play } = yield* opened();
      yield* press(play)("Calculations and sources");
      yield* play.expect(Locator.testId("/sources")).toExist();
    })
  );

  it.effect(
    "tells apart a product nobody knows and one nobody could ask about",
    () =>
      Effect.gen(function* () {
        const { open, shop } = yield* makeAisle();
        shop.products.length = 0;
        const { play } = yield* open(page(skyr.barcode));
        yield* soon(play.expect(words("Unknown product")).toExist());
        yield* play.expect(labelled("Try again")).toBeAbsent();

        yield* press(play)("Describe it");
        yield* play.expect(Locator.testId("/log")).toExist();
        yield* play.expect(screen).toBeAbsent();
      })
  );

  it.effect("puts protein where its share of the energy falls", () =>
    Effect.gen(function* () {
      const { play } = yield* opened();
      yield* press(play)("Protein, learn more");

      // 11 g bring 69% of 64 kcal, past the end of a scale of 30%.
      const scale = play.root.get(Locator.testId("/nutrient/protein"));
      const places = Arr.map(
        Locator.elements(scale),
        ({ props }) => props?.["left"]
      );
      expect(places).toContain("100%");
    })
  );

  it.effect("asks again when the connection was at fault", () =>
    Effect.gen(function* () {
      const { open, shop } = yield* makeAisle();
      shop.away = true;
      const { play } = yield* open(page(skyr.barcode));
      yield* soon(play.expect(words("That didn’t work")).toExist());

      shop.away = false;
      yield* press(play)("Try again");
      yield* soon(play.expect(words("Plain skyr")).toExist());
    })
  );

  it.effect("asks nobody about a code that is no barcode", () =>
    Effect.gen(function* () {
      const { open } = yield* makeAisle();
      const { play } = yield* open(page("123456789"));

      yield* soon(play.expect(words("Unknown product")).toExist());
    })
  );

  it.effect("reads the catalogue on the phone before the network", () =>
    Effect.gen(function* () {
      const { device, open, shelf, shop } = yield* makeAisle();
      yield* shelf.holdFrench({ rows: [ham] });
      shop.away = true;
      const { play } = yield* open(page(ham.barcode));
      yield* soon(play.expect(words("Jambon cuit")).toExist());

      yield* play.expect(labelled("Score 14 out of 100, Bad")).toExist();

      // This catalogue does not say what is a drink.
      yield* press(play)("Salt, learn more");
      yield* play.expect(words(/^We do not know if/u)).toExist();

      // The authority that judged an additive is one press away.
      yield* press(play)("EFSA opinion on E250, on efsa.example.test");
      expect(device.log()).toContainEqual(
        expect.objectContaining({
          _tag: "OpenURL",
          url: "https://efsa.example.test/e250",
        })
      );
    })
  );
});

layer(aislePhone, { buildPerTest: true })("better products", (it) => {
  it.effect("take the place of the one on the page", () =>
    Effect.gen(function* () {
      const { open, shop } = yield* makeAisle();
      const other = {
        ...skyr,
        barcode: "3033710065974",
        name: "Yaourt grec",
        nameEn: null,
        nutriscoreGrade: "c",
      };
      shop.products.push(other);
      shop.better = [
        {
          barcode: skyr.barcode,
          brand: null,
          imageUrl: null,
          kcalPer100: 64,
          name: "Skyr nature",
          nameEn: null,
          novaGroup: 1,
          nutriscoreGrade: "a",
        },
      ];
      const { play } = yield* open(page(other.barcode));
      yield* soon(play.expect(words("Instead")).toExist());
      yield* press(play)("More");
      yield* press(play)("View Skyr nature");

      yield* soon(play.expect(words("Plain skyr")).toExist());
      // The amount was said of the other one.
      yield* play.expect(words("For 150\u00A0g · 96\u00A0cal")).toExist();
      yield* press(play)("Salt, learn more");
      yield* play
        .expect(
          Locator.inside(Locator.testId("/nutrient/salt"), words("Plain skyr"))
        )
        .toExist();
    })
  );
});

layer(aislePhone, { buildPerTest: true })("a product eaten", (it) => {
  it.effect("is a meal of the day, with its packaging, and can be undone", () =>
    Effect.gen(function* () {
      const { eaten, phone, play, played } = yield* opened();
      // In the shop, where nothing leaves the phone.
      phone.network.up = false;
      yield* press(play)("Add");
      yield* soon(play.expect(screen).toBeAbsent());

      const { meals } = yield* eaten;
      const [meal] = meals;
      expect(meals).toHaveLength(1);
      expect(meal).toMatchObject({
        items: [
          {
            confidence: 1,
            name: "Plain skyr (Synthetic Dairy)",
            portion: { grams: 150, kcal: 96, proteinG: 16.5, unit: "g" },
          },
        ],
        source: "barcode",
        spread: 0,
        title: "Plain skyr",
      });
      const mealId = meal?.id ?? "";
      expect(meal?.photos).toStrictEqual([
        photoKey({ day: monday, mealId, position: 0 }),
      ]);
      expect(phone.files.has(`file:///documents/pending/${mealId}.jpg`)).toBe(
        true
      );
      expect(played).toContain("success");

      yield* play.expect(words(/^Added to \w+, 96\u00A0cal$/u)).toExist();
      yield* press(play)("Undo");
      yield* soon(eaten.pipe(resembles({ meals: [] })));
    })
  );

  it.effect("is one meal, even pressed again before the button is busy", () =>
    Effect.gen(function* () {
      const { eaten, play } = yield* opened();
      const add = play.root.get(labelled("Add"));
      add.fire("press", { x: 0, y: 0 });
      add.fire("press", { x: 0, y: 0 });
      yield* soon(play.expect(screen).toBeAbsent());
      yield* eaten.pipe(resembles({ meals: [{ title: "Plain skyr" }] }));
    })
  );

  it.effect("says so when it cannot be undone", () =>
    Effect.gen(function* () {
      const { device, eaten, phone, play } = yield* opened();
      yield* press(play)("Add");
      yield* soon(play.expect(words("Undo")).toExist());
      Object.assign(phone.store, { set: () => Effect.fail("full") });
      yield* press(play)("Undo");
      yield* soon(
        Effect.sync(() =>
          expect(device.log()).toContainEqual(
            expect.objectContaining({
              _tag: "Alert",
              title: "The meal is still there, the undo didn’t go through.",
            })
          )
        )
      );
      yield* eaten.pipe(resembles({ meals: [{ title: "Plain skyr" }] }));
    })
  );

  it.effect("does without a picture that does not come", () =>
    Effect.gen(function* () {
      const { eaten, pictures, play } = yield* opened();
      pictures.answer = () => new Response(null, { status: 404 });
      yield* press(play)("Add");

      yield* soon(play.expect(screen).toBeAbsent());
      yield* eaten.pipe(
        Effect.map(({ meals }) => Arr.map(meals, ({ photos }) => photos)),
        answers([[]])
      );
    })
  );

  it.effect("stays on the page when the phone could not keep it", () =>
    Effect.gen(function* () {
      const { eaten, phone, play } = yield* opened();
      phone.network.up = false;
      const { set } = phone.store;
      Object.assign(phone.store, { set: () => Effect.fail("full") });
      yield* press(play)("Add");
      yield* soon(
        play
          .expect(
            words(
              "This product didn’t make it to your journal. Try again in a moment."
            )
          )
          .toExist()
      );
      expect([...phone.files.keys()]).toStrictEqual([]);

      Object.assign(phone.store, { set });
      yield* press(play)("Try again");
      yield* soon(play.expect(screen).toBeAbsent());
      yield* eaten.pipe(resembles({ meals: [{ title: "Plain skyr" }] }));
    })
  );

  it.effect("closes every sheet under it", () =>
    Effect.gen(function* () {
      const { open } = yield* makeAisle();
      const { go, play } = yield* open(AppRoute.Session());
      yield* go(page(skyr.barcode));
      yield* soon(play.expect(words("Plain skyr")).toExist());
      yield* press(play)("Add");

      yield* soon(play.expect(screen).toBeAbsent());
      yield* play.expect(Locator.testId("/session")).toBeAbsent();
      yield* play.expect(Locator.testId("/")).toExist();
    })
  );
});
