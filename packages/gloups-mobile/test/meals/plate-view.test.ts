import { expect, layer } from "@effect/vitest";
import type { DayMeal } from "@gloups/domain/Day/Meal";
import type { MealTip } from "@gloups/domain/Library/tips";
import { atWallClock, dayKey } from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Str from "effect/String";
import { Locator } from "effect/ui/testing";

import { MealPlate } from "../../src/meals/components/MealPlate.ts";
import { MealEdit } from "../../src/meals/edits.ts";
import { phone } from "../cards/phone.ts";
import { benchIn, labelled, say } from "../kit/bench.ts";
import { chicken, curry, food, juice, oil, rice } from "./foods.ts";

const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
const DATE = "2026-09-10";
const at = (hour: number, minute: number, date = DATE) =>
  atWallClock(date, hour * 60 + minute, zone);

/** The phone's time, at this instant. */
const timeAt = (now: number) => ({ date: dayKey(now, zone), now, zone });

const dinner = curry({ eatenAt: at(19, 20), mealType: "dinner" });

const plate = (
  meal: DayMeal = dinner,
  props: Partial<Parameters<typeof MealPlate>[1]["props"]> = {},
  around: Parameters<typeof benchIn>[0] = {}
) =>
  benchIn(around)((h) =>
    MealPlate(h, {
      onEmit: {
        Edited: ({ edit }) => say(edit),
        PressedAdd: () => say("add"),
        PressedCorrect: () => say("correct"),
        PressedPhoto: () => say("photo"),
        PressedPin: ({ itemId }) => say(`pin ${itemId}`),
      },
      props: {
        adding: false,
        at: timeAt(at(20, 20)),
        corrects: true,
        meal,
        pinned: null,
        splits: false,
        thumbnail: true,
        tip: null,
        ...props,
      },
    })
  );

const isFood = (label: unknown) =>
  Predicate.isString(label) && Str.startsWith(label, "Show the details");

layer(phone(), { buildPerTest: true })("a meal on its sheet", (it) => {
  it.effect("leads from its figures to where they come from", () =>
    Effect.gen(function* () {
      const { play } = yield* plate();
      yield* play.expect(labelled("Calculations and sources")).toExist();
    })
  );

  it.effect("shows one figure, and says it is an estimate", () =>
    Effect.gen(function* () {
      const { play } = yield* plate();
      for (const text of [
        "438",
        "cal, roughly",
        "41\u00A0g prot.",
        "52\u00A0g carbs",
        "5\u00A0g fat",
        "Basmati rice",
        "180 g",
        "Dinner · 7:20\u00A0PM",
      ]) {
        yield* play.expect(Locator.text(text)).toExist();
      }
      yield* play.expect(Locator.text(/fiber/iu)).toBeAbsent();
    })
  );

  it.effect("offers a photo only when there is one", () =>
    Effect.gen(function* () {
      const photo = labelled("See the photo full size");
      const without = yield* plate({ ...dinner, photos: [] });
      expect(without.props(photo)).toMatchObject({ accessible: false });

      const pictured = yield* plate({ ...dinner, photos: ["sam/m1/0.jpg"] });
      expect(pictured.props(photo)).toMatchObject({ accessible: true });
    })
  );

  it.effect("claims no estimate on declared values", () =>
    Effect.gen(function* () {
      const { play } = yield* plate({ ...dinner, spread: 0 });
      yield* play.expect(Locator.text("cal")).toExist();
    })
  );

  it.effect("opens a food on its macros and what else it may be", () =>
    Effect.gen(function* () {
      const { play, press, said } = yield* plate();
      yield* play.expect(Locator.text("Or rather")).toBeAbsent();
      yield* press("Show the details of Basmati rice");

      yield* play.expect(Locator.text("52 g")).toExist();
      yield* play.expect(Locator.text("Carbs")).toHaveCount(1);
      yield* play.expect(Locator.text("Or rather")).toHaveCount(1);
      yield* press("Replace Basmati rice with Brown rice");
      yield* press("Remove Basmati rice from the meal");

      expect(said()).toStrictEqual([
        MealEdit.Swapped({ itemId: "m1.0", name: "Brown rice" }),
        MealEdit.Removed({ itemId: "m1.0" }),
      ]);
    })
  );

  it.effect("fixes one portion, by a step or by a figure typed in", () =>
    Effect.gen(function* () {
      const { play, press, said } = yield* plate(
        dinner,
        {},
        { language: "fr" }
      );
      yield* press("Voir le détail de Basmati rice");
      yield* press("Plus");
      yield* play.fire(labelled("Quantité"), "input", { value: "62,5" });
      yield* play.fire(labelled("Quantité"), "endEditing", { value: "62,5" });

      expect(said()).toStrictEqual([
        MealEdit.Resized({ itemId: "m1.0", quantity: 190, unit: undefined }),
        MealEdit.Resized({ itemId: "m1.0", quantity: 62.5, unit: undefined }),
      ]);
    })
  );

  it.effect("says the same portion in another unit, with its number", () =>
    Effect.gen(function* () {
      const eggs = food({
        name: "Egg",
        portion: { grams: 120, quantity: 2, unit: "pièce" },
      });
      const { play, press, said } = yield* plate(
        curry({ foods: [rice, eggs] })
      );
      yield* press("Show the details of Basmati rice");
      yield* press("Change unit");
      yield* press("bowl");
      yield* play.expect(labelled("bowl")).toBeAbsent();
      yield* press("Hide the details of Basmati rice");

      yield* press("Show the details of Egg");
      yield* press("Change unit");
      yield* press("g");

      // A hundred and eighty grams of rice is one bowl; two eggs weigh 120 g.
      expect(said()).toStrictEqual([
        MealEdit.Resized({ itemId: "m1.0", quantity: 1, unit: "bol" }),
        MealEdit.Resized({ itemId: "m1.1", quantity: 120, unit: "g" }),
      ]);
    })
  );

  it.effect("puts the food nobody could name on top, with its answers", () =>
    Effect.gen(function* () {
      const { play, press, props, said } = yield* plate(
        curry({ foods: [rice, chicken, juice] })
      );
      yield* play.expect(Locator.text("To check")).toHaveCount(1);
      const rows = play.root.all(
        Locator.make("the foods", (root) =>
          Arr.filter(Locator.elements(root), ({ props: given }) =>
            isFood(given?.["accessibilityLabel"])
          )
        )
      );
      expect(rows[0]?.props?.["accessibilityLabel"]).toBe(
        "Show the details of Apple juice"
      );
      expect(props(labelled("Yes, it was Apple juice"))).toBeDefined();

      yield* press("Yes, it was Apple juice");
      yield* press("Replace Apple juice with Unsweetened tea");
      yield* press("Apple juice, it was nothing");
      expect(said()).toStrictEqual([
        MealEdit.Confirmed({ itemId: "m1.2" }),
        MealEdit.Swapped({ itemId: "m1.2", name: "Unsweetened tea" }),
        MealEdit.Removed({ itemId: "m1.2" }),
      ]);
    })
  );

  it.effect("never offers to take the last food out", () =>
    Effect.gen(function* () {
      const { play, press } = yield* plate(curry({ foods: [rice, oil] }), {
        splits: true,
      });
      yield* press("Show the details of Basmati rice");
      yield* play
        .expect(labelled("Remove Basmati rice from the meal"))
        .toBeAbsent();
      yield* play.expect(Locator.text("Split off")).toBeAbsent();
    })
  );

  it.effect("asks about the cooking fat on one line of the plate", () =>
    Effect.gen(function* () {
      const { play, press, said } = yield* plate(
        curry({ foods: [rice, chicken, oil] })
      );
      yield* play.expect(Locator.text("Cooking fat")).toExist();
      yield* play.expect(Locator.text("10\u00A0g of oil or butter")).toExist();
      yield* play.expect(Locator.text("Olive oil")).toBeAbsent();
      yield* press("No fat");
      yield* press("Yes, cooked with fat, in a pan or oven");
      expect(said()).toStrictEqual([
        MealEdit.Cooked({ fat: false }),
        MealEdit.Cooked({ fat: true }),
      ]);
    })
  );

  it.effect("offers one tip, as the last line of the plate", () =>
    Effect.gen(function* () {
      const tip: MealTip = {
        action: { itemId: "m1.0", kind: "resize", quantity: 90 },
        deltaKcal: -120,
        deltaProteinG: 0,
        text: "Half the rice",
      };
      const { play, press, said } = yield* plate(dinner, { tip });
      yield* play.expect(Locator.text("-120\u00A0cal")).toExist();
      yield* press("Half the rice");
      expect(said()).toStrictEqual([MealEdit.TookTip({ action: tip.action })]);
    })
  );

  it.effect(
    "keeps a food as a favourite, or splits it off, in the journal",
    () =>
      Effect.gen(function* () {
        const { press, said } = yield* plate(dinner, {
          pinned: ["m1.1"],
          splits: true,
        });
        yield* press("Show the details of Basmati rice");
        yield* press("Keep Basmati rice as a favorite");
        yield* press("Split off, make Basmati rice a separate meal");
        yield* press("Show the details of Grilled chicken");
        yield* press("Remove Grilled chicken from favorites");
        expect(said()).toStrictEqual([
          "pin m1.0",
          MealEdit.SplitOff({ itemId: "m1.0" }),
          "pin m1.1",
        ]);
      })
  );

  it.effect("shows that a food is on its way", () =>
    Effect.gen(function* () {
      const { props } = yield* plate(dinner, { adding: true });
      expect(props(labelled("Add a food"))).toMatchObject({
        accessibilityState: { busy: true, disabled: true },
      });
    })
  );
});

const moment = "Dinner · 7:20\u00A0PM, change the moment";

layer(phone(), { buildPerTest: true })("the moment of a meal", (it) => {
  it.effect("is changed from the sheet behind it", () =>
    Effect.gen(function* () {
      const { play, press, said } = yield* plate();
      yield* play.expect(labelled("File under Breakfast")).toBeAbsent();
      yield* press(moment);
      yield* press("File under Breakfast");
      yield* play.expect(labelled("File under Breakfast")).toBeAbsent();
      expect(said()).toStrictEqual([MealEdit.Filed({ mealType: "breakfast" })]);
    })
  );

  it.effect("moves to the hour it was eaten, or to yesterday at its own", () =>
    Effect.gen(function* () {
      const { play, press, said } = yield* plate();
      yield* press(moment);
      yield* press("Log this meal 1\u00A0hr ago");
      yield* press("Log this meal yesterday");
      yield* play.fire(Locator.tag("dateTimeWheel"), "change", {
        timestamp: at(8, 5) + 31_000,
      });
      expect(said()).toStrictEqual([
        MealEdit.Eaten({ at: at(19, 20) }),
        MealEdit.Eaten({ at: at(19, 20, "2026-09-09") }),
        MealEdit.Eaten({ at: at(8, 5) }),
      ]);
    })
  );

  it.effect("says so when the meal is not from today", () =>
    Effect.gen(function* () {
      const { play } = yield* plate(dinner, {
        at: timeAt(at(9, 0, "2026-09-11")),
      });
      yield* play
        .expect(Locator.text("Dinner · yesterday 7:20\u00A0PM"))
        .toExist();
    })
  );

  it.effect(
    "on Android, opens the phone's own clock each time it is asked",
    () =>
      Effect.gen(function* () {
        const { play, press } = yield* plate(dinner, {}, { os: "android" });
        yield* press(moment);
        yield* play.expect(Locator.tag("dateTimeWheel")).toBeAbsent();
        yield* press("What time, 7:20\u00A0PM");
        yield* play.expect(Locator.tag("dateTimeWheel")).toHaveCount(1);
      })
  );
});
