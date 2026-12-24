import { expect, layer } from "@effect/vitest";
import { atWallClock } from "@gloups/domain/rules/calendar";
import type { MealView } from "@gloups/domain/rules/meal";
import { planOf } from "@gloups/domain/rules/planned";
import { app } from "@gloups/ui/tokens";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";

import { DayTotal } from "../../src/cards/DayTotal.ts";
import { HabitRow, type RowHabit } from "../../src/cards/HabitRow.ts";
import { type CardMeal, cardMeal, MealCard } from "../../src/cards/MealCard.ts";
import { PlannedCard } from "../../src/cards/PlannedCard.ts";
import { ReadingRow } from "../../src/days/components/ReadingRow.ts";
import { reading } from "../days/fixtures.ts";
import { benchIn, labelled, say, withProp } from "../kit/bench.ts";
import { phone } from "./phone.ts";

const PHONE_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

const meal: CardMeal = {
  eatenAt: atWallClock("2026-09-10", 12 * 60 + 45, PHONE_ZONE),
  id: "m1",
  mealType: "lunch",
  photos: [],
  source: "photo",
  title: "Poke bowl saumon",
  totalKcal: 1640,
  unsure: false,
};

/** The meal as the day's summary has it, its one food as sure as this. */
const guessed = (confidence: number): MealView => ({
  ...meal,
  alcoholG: 0,
  carbG: 52,
  eatenShare: 1,
  fatG: 24,
  fiberG: 6,
  hasPhoto: false,
  items: [
    {
      alcoholG: 0,
      alternatives: [],
      carbG: 52,
      confidence,
      fatG: 24,
      fiberG: 6,
      grams: null,
      hidden: false,
      id: "m1.0",
      kcal: 1640,
      name: "Saumon",
      proteinG: 38,
      quantity: 1,
      unit: "portion",
    },
  ],
  kcalHigh: 1700,
  kcalLow: 1590,
  model: null,
  proteinG: 38,
  scale: null,
  scaleFactor: 1,
});

const inFrench = benchIn({ language: "fr", locale: "fr-FR" });
const opens =
  "Poke bowl saumon, 1\u202F640 calories, déjeuner à 12\u00A0h\u00A045";
const waits = "Poke bowl saumon, en attente de réseau";

layer(phone(), { buildPerTest: true })("a meal eaten", (it) => {
  it.effect("opens when pressed", () =>
    Effect.gen(function* () {
      const drawn = yield* inFrench((h) =>
        MealCard(h, { meal, onOpen: say("m1") })
      );
      yield* drawn.press(opens);

      expect(drawn.said()).toStrictEqual(["m1"]);
      expect(drawn.props(labelled(opens))["accessibilityHint"]).toBe(
        "Ouvre le repas"
      );
      yield* drawn.play
        .expect(Locator.text("Déjeuner · 12\u00A0h\u00A045"))
        .toExist();
    })
  );

  it.effect("stays shut while it waits for a connection", () =>
    Effect.gen(function* () {
      const drawn = yield* inFrench((h) =>
        MealCard(h, { meal, onOpen: say("m1"), pending: true })
      );

      expect(drawn.props(labelled(waits))).toMatchObject({
        accessibilityState: { disabled: true },
        opacity: 0.4,
      });
      yield* drawn.play.expect(Locator.text("...")).toExist();
    })
  );

  it.effect("keeps its colours when it is only to be read", () =>
    Effect.gen(function* () {
      const drawn = yield* inFrench((h) => MealCard(h, { meal }));

      expect(drawn.props(labelled(opens))).toMatchObject({
        accessibilityState: { disabled: true },
        opacity: 1,
      });
    })
  );

  it.effect("says the hour alone under a heading that names the moment", () =>
    Effect.gen(function* () {
      const drawn = yield* inFrench((h) =>
        MealCard(h, { meal, moment: false })
      );

      yield* drawn.play.expect(Locator.text(/Déjeuner/u)).toBeAbsent();
      yield* drawn.play.expect(Locator.text("12\u00A0h\u00A045")).toExist();
    })
  );

  it.effect("is marked while a food of it is still a guess", () =>
    Effect.gen(function* () {
      const mark = labelled("Une ligne à confirmer");
      const unsure = yield* inFrench((h) =>
        MealCard(h, { meal: cardMeal(guessed(0.49)) })
      );
      const sure = yield* inFrench((h) =>
        MealCard(h, { meal: cardMeal(guessed(0.5)) })
      );

      yield* unsure.play.expect(mark).toExist();
      yield* sure.play.expect(mark).toBeAbsent();
    })
  );
});

/** What a press does, as the row draws it at its end. */
const sign = {
  chevron: withProp("d")("M9 5.5l6.5 6.5L9 18.5"),
  plus: withProp("d")("M12 5v14M5 12h14"),
};
const plan = {
  ...planOf({ title: "Dhal de lentilles", totalKcal: 520 }),
  mealType: "dinner",
} as const;

layer(phone(), { buildPerTest: true })("a meal planned", (it) => {
  it.effect("opens, and says when it is a box", () =>
    Effect.gen(function* () {
      const drawn = yield* inFrench((h) => [
        PlannedCard(h, { id: "a", meal: plan, onPress: say("a") }),
        PlannedCard(h, {
          id: "b",
          meal: { ...plan, batchId: "b1", mealType: "snack" },
        }),
      ]);
      yield* drawn.press("Dîner prévu, Dhal de lentilles, 520 calories");

      expect(drawn.said()).toStrictEqual(["a"]);
      yield* drawn.play.expect(sign.chevron).toExist();
      yield* drawn.play.expect(sign.plus).toBeAbsent();
      // The day it describes has not happened: its picture is faded.
      expect(drawn.play.root.all(withProp("opacity")(0.55))).toHaveLength(2);
      yield* drawn.play.expect(Locator.text("Dîner prévu")).toExist();
      yield* drawn.play
        .expect(Locator.text("Collation prévue · boîte du batch"))
        .toExist();
    })
  );

  it.effect("is added as it is when it is the usual one", () =>
    Effect.gen(function* () {
      const drawn = yield* inFrench((h) => [
        PlannedCard(h, { id: "a", meal: plan, onPress: say("a"), usual: true }),
        PlannedCard(h, {
          id: "b",
          meal: { ...plan, mealType: "snack" },
          onPress: say("b"),
          usual: true,
        }),
      ]);
      expect(drawn.play.root.all(sign.plus)).toHaveLength(2);
      yield* drawn.play.expect(sign.chevron).toBeAbsent();
      yield* drawn.press(
        "Ajouter ton dîner habituel, Dhal de lentilles, 520 calories"
      );
      yield* drawn.press(
        "Ajouter ta collation habituelle, Dhal de lentilles, 520 calories"
      );

      expect(drawn.said()).toStrictEqual(["a", "b"]);
    })
  );
});

layer(phone(), { buildPerTest: true })("a day's total", (it) => {
  it.effect("turns once the objective is passed", () =>
    Effect.gen(function* () {
      const drawn = yield* inFrench((h) => [
        DayTotal(h, { objective: 2000, total: 2000 }),
        DayTotal(h, { objective: 1999, total: 2000 }),
        DayTotal(h, { total: 1500 }),
      ]);
      const dots = drawn.play.root.all(withProp("width")(8));

      expect(
        Arr.map(dots, ({ props }) => props?.["backgroundColor"])
      ).toStrictEqual([app.light.positive, app.light.accent]);
      yield* drawn.play
        .expect(Locator.text("2\u202F000 / 1\u202F999\u00A0cal"))
        .toExist();
      yield* drawn.play.expect(Locator.text("1\u202F500\u00A0cal")).toExist();
    })
  );
});

const habits: readonly RowHabit[] = [
  {
    detail: "2 portions",
    favorite: true,
    id: "h1",
    title: "Porridge",
    totalKcal: 420,
  },
  {
    detail: "5 fois",
    favorite: false,
    id: "h2",
    title: "Café",
    totalKcal: 5,
  },
];

const list = (logging: string | null) =>
  inFrench((h) =>
    Arr.map(habits, (habit, index) =>
      HabitRow(h, {
        divider: index > 0,
        habit,
        logging,
        onLog: say(habit.id),
      })
    )
  );

layer(phone(), { buildPerTest: true })("a habit", (it) => {
  it.effect("is logged again in one press", () =>
    Effect.gen(function* () {
      const drawn = yield* list(null);
      yield* drawn.press("Reprendre Café");

      expect(drawn.said()).toStrictEqual(["h2"]);
      expect([
        drawn.props(labelled("Reprendre Porridge"))["borderTopWidth"],
        drawn.props(labelled("Reprendre Café"))["borderTopWidth"],
      ]).toStrictEqual([0, 0.5]);
    })
  );

  it.effect("holds the others while one is on its way", () =>
    Effect.gen(function* () {
      const drawn = yield* list("h1");

      expect([
        drawn.props(labelled("Reprendre Porridge")),
        drawn.props(labelled("Reprendre Café")),
      ]).toMatchObject([
        { accessibilityState: { busy: true, disabled: true }, opacity: 1 },
        { accessibilityState: { busy: false, disabled: true }, opacity: 0.4 },
      ]);
      yield* drawn.play.expect(Locator.tag("activityIndicator")).toHaveCount(1);
    })
  );

  it.effect("says of a plate nobody could read only that", () =>
    Effect.gen(function* () {
      const { play } = yield* benchIn({})((h) =>
        ReadingRow(h, {
          isWaiting: false,
          mealType: "dinner",
          onOpen: say("open"),
          reading: reading({
            aim: {
              _tag: "NewMeal",
              evidence: {
                _tag: "Photo",
                depth: null,
                key: "sam/m-1/0.jpg",
                note: null,
              },
            },
            failed: "used_up",
            hour: 20,
          }),
        })
      );

      yield* play
        .expect(
          labelled("A photo of your plate, The free AI is used up for today")
        )
        .toExist();
      // Nothing is being worked out any more.
      yield* play.expect(Locator.text("...")).toBeAbsent();
    })
  );
});
