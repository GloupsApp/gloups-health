import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer as suite } from "@effect/vitest";
import { ChangePantry } from "@gloups/domain/Kitchen/ChangePantry.command";
import { ShoppingList } from "@gloups/domain/Kitchen/ShoppingList.aggregate";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as TestClock from "effect/testing/TestClock";
import { Locator, TestHost } from "effect/ui/testing";

import { CoursesPage } from "../../src/pages/courses.ts";
import { stockUp } from "../../src/plans/planning.ts";
import { AppRoute } from "../../src/routes.ts";
import { labelled, withProp } from "../kit/bench.ts";
import { alerts, answer, layer, makeKitchen, shows } from "../plans/phone.ts";
import { date, eventually, sam } from "../sync/journal.ts";

const lines = (...names: readonly (readonly [string, string | null])[]) =>
  Arr.map(names, ([name, quantity]) => ({
    alternative: null,
    name,
    quantity,
  }));

/** What a dinner needs, tonight unless said otherwise. */
const dinner = (
  title: string,
  ingredients: ReturnType<typeof lines>,
  on = date
) =>
  stockUp({
    date: on,
    mealType: "dinner",
    person: sam,
    plan: { ingredients, title },
  });

const opened = (kitchen: Effect.Success<typeof makeKitchen>) =>
  Effect.gen(function* () {
    const drawn = yield* kitchen.open((h) => CoursesPage(h, {}));
    yield* shows(drawn, Locator.text("Your groceries"));

    return { ...kitchen, ...drawn, drawn };
  });

/** Onions for two dinners, and salmon for the one of tonight. */
const page = Effect.gen(function* () {
  const kitchen = yield* makeKitchen;
  yield* kitchen.did(
    dinner("Pie", lines(["Onions", "2"], ["Salmon", "300 g"])),
    dinner("Soup", lines(["Leeks", "3"]), "2026-12-23")
  );
  const shown = yield* opened(kitchen);
  yield* shows(shown.drawn, Locator.text("3 items to get out of 3"));

  return shown;
});

const onList = ShoppingList.use((lists) => lists.get(sam)).pipe(
  Effect.map(({ items, pantry }) => ({
    items: Arr.map(items, ({ checked, name }) => [name, checked]),
    pantry,
  }))
);

const type = (
  { play }: Pick<Effect.Success<ReturnType<typeof opened>>, "play">,
  text: string
) =>
  Effect.gen(function* () {
    const field = labelled("Item to add");
    yield* play.fire(field, "input", { value: text });
    yield* play.fire(field, "submit", { value: text });
  });

suite(layer, { buildPerTest: true })("the groceries", (it) => {
  it.effect("are read aisle by aisle, tonight's tagged", () =>
    Effect.gen(function* () {
      const { play } = yield* page;
      for (const text of [
        "Fruits and vegetables",
        "Onions, 2",
        "Seafood",
        "Salmon, 300 g",
        "for Soup",
      ]) {
        yield* play.expect(Locator.text(text)).toExist();
      }
      yield* play.expect(labelled("Salmon, for tonight")).toExist();
      yield* play.expect(labelled("Leeks")).toExist();
      yield* play.expect(Locator.text("tonight")).toHaveCount(2);
    })
  );

  it.effect("are ticked in a shop with no network, and sent later", () =>
    Effect.gen(function* () {
      const { drawn, network, play, press } = yield* page;
      network.up = false;
      yield* press("Salmon, for tonight");
      yield* shows(drawn, Locator.text("2 items to get out of 3"));
      yield* play.expect(labelled("Salmon")).toExist();
      yield* type(drawn, "  Dish soap ");
      yield* shows(drawn, Locator.text("3 items to get out of 4"));
      yield* play.expect(Locator.text("Household")).toExist();
      expect(drawn.props(labelled("Item to add"))["value"]).toBe("");

      yield* press("Dish soap");
      yield* shows(drawn, Locator.text("2 items to get out of 4"));
    })
  );

  it.effect("keep on the server what was ticked", () =>
    Effect.gen(function* () {
      const { drawn, press } = yield* page;
      yield* type(drawn, "Leek");
      yield* shows(drawn, Locator.text("4 items to get out of 4"));
      // Two lines of the same thing are one here.
      yield* press("Leeks");
      yield* shows(drawn, Locator.text("2 items to get out of 4"));
      yield* eventually(
        Effect.map(onList, ({ items }) => items),
        [
          ["Onions", false],
          ["Salmon", false],
          ["Leeks", true],
          ["Leek", true],
        ]
      );
    })
  );

  it.effect("are held to be taken off, or kept at home for good", () =>
    Effect.gen(function* () {
      const { drawn, network, play } = yield* page;
      // The answer comes once the screen is still, and the last line leaves after it.
      network.slow.set(
        "ChangePantry",
        TestClock.withLive(Effect.sleep("50 millis"))
      );
      yield* play.fire(labelled("Leeks"), "longPress", { x: 0, y: 0 });
      yield* answer("Cancel");
      yield* play.expect(labelled("Leeks")).toExist();
      yield* play.fire(labelled("Leeks"), "longPress", { x: 0, y: 0 });
      yield* answer("Remove from the list");
      yield* shows(drawn, Locator.text("2 items to get out of 2"));

      // As a screen reader does it.
      yield* play.fire(labelled("Onions, for tonight"), "accessibilityAction", {
        actionName: "longpress",
      });
      yield* answer("Always in the pantry");
      yield* shows(
        drawn,
        Locator.text("Always in the pantry, never added: onions.")
      );
      yield* eventually(onList, {
        items: [["Salmon", false]],
        pantry: ["onions"],
      });
      const asked = yield* alerts;
      expect(asked).toStrictEqual(["Leeks", "Leeks", "Onions"]);
    })
  );

  it.effect("keep a pantry of eighty words, the last ones told", () =>
    Effect.gen(function* () {
      const kitchen = yield* makeKitchen;
      const long = "Extra virgin olive oil from the first cold press";
      yield* kitchen.did(
        {
          write: ChangePantry.make({
            add: Arr.makeBy(80, (n) => `thing ${n}`),
            person: sam,
            remove: [],
          }),
        },
        dinner("Pie", lines([long, null]))
      );
      const { drawn, play } = yield* opened(kitchen);
      const row = labelled(`${long}, for tonight`);
      yield* shows(drawn, row);
      yield* play.fire(row, "longPress", { x: 0, y: 0 });
      yield* answer("Always in the pantry");
      yield* eventually(
        Effect.map(onList, ({ items, pantry }) => [
          items.length,
          pantry.length,
          pantry.at(-1),
        ]),
        [0, 80, "extra virgin olive oil from the first co"]
      );
    })
  );

  it.effect("are shared as they are read", () =>
    Effect.gen(function* () {
      const { drawn, press } = yield* page;
      const device = yield* TestDevice.TestDevice;
      yield* press("Leeks");
      yield* shows(drawn, Locator.text("2 items to get out of 3"));
      yield* press("Share the list");
      expect(device.log()).toContainEqual(
        expect.objectContaining({
          _tag: "Share",
          message:
            "My groceries\n\nFruits and vegetables\n- Onions (2)\n\nSeafood\n- Salmon (300 g)",
        })
      );
    })
  );

  it.effect("are cleared once the person is sure", () =>
    Effect.gen(function* () {
      const { drawn, play, press } = yield* page;
      yield* press("Clear the list");
      yield* answer("Cancel");
      yield* play.expect(labelled("Leeks")).toExist();
      yield* press("Clear the list");
      yield* answer("Clear");
      yield* shows(drawn, Locator.text("Nothing for now"));
      yield* play.expect(labelled("Clear the list")).toBeAbsent();
      yield* play.expect(labelled("Store mode")).toBeAbsent();
    })
  );

  it.effect("lead to the scanner and to the kitchen's settings", () =>
    Effect.gen(function* () {
      const kitchen = yield* makeKitchen;
      yield* kitchen.did(
        {
          write: ChangePantry.make({ add: ["rice"], person: sam, remove: [] }),
        },
        dinner("Pie", lines(["Leeks", null]))
      );
      const { drawn, press, went } = yield* opened(kitchen);
      yield* shows(drawn, labelled("Your pantry"));
      yield* press("Your pantry");
      yield* press("Store mode");
      yield* press("Close");
      expect(went).toStrictEqual([
        AppRoute.Kitchen(),
        AppRoute.Scanner({ search: { mode: "shop" } }),
        "back",
      ]);
    })
  );

  it.effect("say nothing of a list the phone never saw", () =>
    Effect.gen(function* () {
      const kitchen = yield* makeKitchen;
      kitchen.network.up = false;
      const { drawn, play, press } = yield* opened(kitchen);
      yield* shows(drawn, Locator.text(/^The server didn't answer/u));
      yield* play.expect(Locator.text("Nothing for now")).toBeAbsent();

      kitchen.network.up = true;
      yield* press("Try again");
      yield* shows(drawn, Locator.text("Nothing for now"));
    })
  );

  for (const [os, lift] of [
    ["ios", 308],
    // Its keyboard stands on the bar the app goes under.
    ["android", 342],
  ] as const) {
    it.effect(`lift the field over the keyboard, on ${os}`, () =>
      Effect.gen(function* () {
        const kitchen = yield* makeKitchen;
        const { play } = yield* kitchen.open((h) => CoursesPage(h, {}), { os });
        const device = yield* TestDevice.TestDevice;
        const lifted = (padding: number) =>
          play.expect(withProp("paddingBottom")(padding)).toExist();
        yield* lifted(34);
        device.showKeyboard(300);
        yield* TestHost.settle;
        yield* lifted(lift);
        device.hideKeyboard();
        yield* TestHost.settle;
        yield* lifted(34);
      })
    );
  }
});
