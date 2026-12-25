import { describe, expect, it } from "@effect/vitest";
import type { Draft } from "@gloups/client/Write";
import { dayOf } from "@gloups/domain/Day/Day.id";
import { DAY_MS } from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";
import * as Str from "effect/String";

import { draftOf, MealEdit } from "../../src/meals/edits.ts";
import { monday, now, sam } from "../sync/journal.ts";
import { curry, food } from "./foods.ts";

const meal = curry();
const zone = "Europe/Paris";
const HOUR = 3_600_000;

const draft = (
  edit: MealEdit,
  said: Partial<Parameters<typeof draftOf>[0]> = {}
) =>
  draftOf({
    day: monday,
    edit,
    language: "fr",
    meal,
    name: "new-name",
    recent: [],
    zone,
    ...said,
  });
const write = (edit: MealEdit, said?: Parameters<typeof draft>[1]) =>
  draft(edit, said)?.write as Draft["write"] | undefined;

describe("a change on a meal", () => {
  it("says more of a food, or the same in another unit", () => {
    expect(
      write(MealEdit.Resized({ itemId: "m1.0", quantity: 90 }))
    ).toMatchObject({
      _tag: "ResizeMealItem",
      day: monday,
      itemId: "m1.0",
      mealId: "m1",
      quantity: 90,
    });
    expect(
      write(MealEdit.Resized({ itemId: "m1.0", quantity: 1, unit: "bol" }))
    ).toMatchObject({ quantity: 1, unit: "bol" });
  });

  it("holds a portion to what the journal takes", () => {
    expect(
      write(MealEdit.Resized({ itemId: "m1.0", quantity: 0 }))
    ).toBeUndefined();
    expect(
      write(MealEdit.Resized({ itemId: "m1.0", quantity: 250_000 }))
    ).toMatchObject({ quantity: 10_000 });
  });

  it("takes a tip as a choice, from which nothing is learned", () => {
    const itemId = "m1.0";
    const took = (action: Parameters<typeof MealEdit.TookTip>[0]["action"]) =>
      write(MealEdit.TookTip({ action }));

    expect(took({ itemId, kind: "resize", quantity: 60 })).toMatchObject({
      _tag: "ResizeMealItem",
      choice: true,
      quantity: 60,
    });
    expect(took({ itemId, kind: "remove" })).toMatchObject({
      _tag: "RemoveMealItem",
      choice: true,
    });
    expect(took({ itemId, kind: "swap", name: "Brown rice" })).toMatchObject({
      _tag: "SwapMealItem",
      choice: true,
      name: "Brown rice",
    });
    expect(write(MealEdit.Removed({ itemId }))).not.toHaveProperty("choice");
  });

  it("files it under another moment, at the hour the person keeps for it", () => {
    // Eleven in Paris is noon: breakfasts were at seven these last days.
    const recent = Arr.makeBy(3, (ago) => ({
      eatenAt: now - (ago + 1) * DAY_MS - 5 * HOUR,
      mealType: "breakfast" as const,
    }));

    expect(
      write(MealEdit.Filed({ mealType: "breakfast" }), { recent })
    ).toMatchObject({
      _tag: "EditMeal",
      eatenAt: now - 5 * HOUR,
      mealType: "breakfast",
    });
    expect(write(MealEdit.Filed({ mealType: "lunch" }))).toBeUndefined();
  });

  it("changes the hour within its day, and the day when the hour is on another", () => {
    expect(write(MealEdit.Eaten({ at: now - HOUR }))).toMatchObject({
      _tag: "EditMeal",
      eatenAt: now - HOUR,
    });
    expect(draft(MealEdit.Eaten({ at: now - DAY_MS }))).toMatchObject({
      meal,
      write: {
        _tag: "MoveMeal",
        eatenAt: now - DAY_MS,
        from: monday,
        mealType: "lunch",
        to: dayOf(sam, "2026-12-20"),
      },
    });
    expect(write(MealEdit.Eaten({ at: now }))).toBeUndefined();
  });

  it("cuts the days on the clock of the phone", () => {
    // Half past midnight in Paris is still the day before in UTC.
    const at = Date.UTC(2026, 11, 21, 23, 30);

    expect(write(MealEdit.Eaten({ at }))).toMatchObject({
      _tag: "MoveMeal",
      to: dayOf(sam, "2026-12-22"),
    });
  });

  it("cuts a sentence to what the journal takes", () => {
    const text = `  ${Str.repeat("a", 1200)}`;

    expect(write(MealEdit.Corrected({ text }))).toMatchObject({
      aim: { text: Str.repeat("a", 1000) },
    });
  });

  it("asks the model under a new name, for the same meal at the same hour", () => {
    const {
      alternatives: _a,
      confidence: _c,
      ...feta
    } = food({ name: "Feta" });

    expect(write(MealEdit.Corrected({ text: "no sauce" }))).toMatchObject({
      _tag: "AskEstimate",
      aim: { _tag: "Correction", text: "no sauce" },
      eatenAt: now,
      language: "fr",
      mealId: "m1",
      readingId: "new-name",
    });
    expect(write(MealEdit.Described({ text: "feta" }))).toMatchObject({
      aim: { _tag: "MoreFoods", text: "feta" },
    });
    expect(draft(MealEdit.Added({ food: feta }))).toMatchObject({
      meal,
      write: { _tag: "AddFoods", items: [feta] },
    });
    expect(write(MealEdit.SplitOff({ itemId: "m1.1" }))).toMatchObject({
      _tag: "SplitMeal",
      itemIds: ["m1.1"],
      newMealId: "new-name",
    });
  });
});
