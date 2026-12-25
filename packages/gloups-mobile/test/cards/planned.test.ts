import { describe, expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";

import { dayName, plannedLabel, plateWeight } from "../../src/cards/planned.ts";

const weigh = (...quantities: readonly (string | null)[]) =>
  plateWeight(Arr.map(quantities, (quantity) => ({ quantity })));

describe("the weight of a plate", () => {
  it("adds up grams and kilos", () => {
    expect(weigh("180 g", "0,5 kg", "150g")).toStrictEqual({
      exact: true,
      grams: 830,
    });
  });

  it("reads the words people write, in both languages", () => {
    expect(weigh("250 grammes", " 30 gr")).toStrictEqual({
      exact: true,
      grams: 280,
    });
    expect(weigh("250 grams", "1 kilogram", "1 gram")).toStrictEqual({
      exact: true,
      grams: 1251,
    });
    expect(weigh("1 lb", "2 oz")).toStrictEqual({ exact: true, grams: 510.3 });
  });

  it("is short of what it cannot weigh", () => {
    expect(weigh("180 g", "2", null)).toStrictEqual({
      exact: false,
      grams: 180,
    });
  });

  it("leaves alone what only starts like a weight", () => {
    expect(weigh("2 gousses", "20 cl")).toStrictEqual({
      exact: false,
      grams: 0,
    });
  });
});

describe("a planned meal", () => {
  it("agrees with its moment in French", () => {
    expect([
      plannedLabel("dinner", "fr"),
      plannedLabel("snack", "fr"),
      plannedLabel("lunch", "en"),
    ]).toStrictEqual(["Dîner prévu", "Collation prévue", "Planned lunch"]);
  });

  it("names its calendar day, wherever the phone is", () => {
    const fr = { language: "fr", locale: "fr-FR" } as const;
    const en = { language: "en", locale: "en-US" } as const;

    expect([
      dayName("2026-11-10", fr),
      dayName("2026-11-10", en),
      dayName("2026-11-10", { ...fr, weekday: "short" }),
      dayName("2026-11-10", { ...en, weekday: "short" }),
      dayName("2027-01-01", fr),
    ]).toStrictEqual([
      "mardi 10",
      "Tuesday 10",
      "mar. 10",
      "Tue 10",
      "vendredi 1er",
    ]);
  });
});
