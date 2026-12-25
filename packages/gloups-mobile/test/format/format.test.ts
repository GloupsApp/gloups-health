import { describe, expect, it } from "@effect/vitest";
import { atWallClock } from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";

import {
  formatCalories,
  formatFreeAgain,
  formatGrams,
  formatKcal,
  formatMealType,
  formatTime,
} from "../../src/format/format.ts";

const FRENCH = { hours24: true, language: "fr", locale: "fr-FR" } as const;
const ENGLISH = { hours24: false, language: "en", locale: "en-US" } as const;
const PHONE_ZONE = new Intl.DateTimeFormat().resolvedOptions().timeZone;

describe("formatKcal", () => {
  it.each([
    ["groups thousands", 1270, "1,270", "1\u202F270"],
    ["groups millions", 1_234_567, "1,234,567", "1\u202F234\u202F567"],
    ["leaves values under a thousand untouched", 950, "950", "950"],
    ["writes a true minus", -200, "\u2212200", "\u2212200"],
  ])("%s", (_, value, english, french) => {
    expect([formatKcal(value, "en"), formatKcal(value, "fr")]).toStrictEqual([
      english,
      french,
    ]);
  });

  it("maps over many values, given the language alone", () => {
    expect(Arr.map([1000, 2000], formatKcal("en"))).toStrictEqual([
      "1,000",
      "2,000",
    ]);
  });
});

it("keeps a unit on its figure's line", () => {
  expect([formatGrams(12.4), formatCalories(1270, "en")]).toStrictEqual([
    "12\u00A0g",
    "1,270\u00A0cal",
  ]);
});

it("names a meal in each language", () => {
  expect([
    formatMealType("breakfast", "en"),
    formatMealType("breakfast", "fr"),
    formatMealType("snack", "fr"),
  ]).toStrictEqual(["Breakfast", "Petit-déjeuner", "Collation"]);
});

it("says when the free AI is back, on the phone's clock", () => {
  const evening = atWallClock("2026-12-24", 22 * 60, "Europe/Paris");
  const pastOne = atWallClock("2026-12-25", 60 + 5, "Europe/Paris");

  // At midnight UTC, which is one in the morning in Paris in winter.
  expect([
    formatFreeAgain(evening, ENGLISH),
    formatFreeAgain(evening, FRENCH),
    formatFreeAgain(pastOne, FRENCH),
  ]).toStrictEqual(["1:00\u00A0AM", "1\u00A0h\u00A000", "1\u00A0h\u00A000"]);
});

it("tells the time on the phone's clock, as each region does", () => {
  const morning = atWallClock("2026-09-09", 8 * 60 + 5, PHONE_ZONE);
  const evening = atWallClock("2026-09-09", 20 * 60 + 5, PHONE_ZONE);

  expect([
    formatTime(morning, FRENCH),
    formatTime(evening, FRENCH),
    formatTime(evening, ENGLISH),
    formatTime(evening, { ...ENGLISH, locale: "en-GB" }),
    // The setting of the phone wins over the habit of its region.
    formatTime(evening, { ...ENGLISH, hours24: true }),
    formatTime(morning, { ...ENGLISH, hours24: true }),
  ]).toStrictEqual([
    "8\u00A0h\u00A005",
    "20\u00A0h\u00A005",
    "8:05\u00A0PM",
    "8:05\u00A0pm",
    "20:05",
    "08:05",
  ]);
});
