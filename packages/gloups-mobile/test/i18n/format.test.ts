import { expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";

import {
  dateFormat,
  formatDate,
  formatDecimal,
  formatNumber,
  withRank,
} from "../../src/i18n/format.ts";

const NOON = Date.UTC(2026, 10, 10, 12);

it("writes a date the way each region does", () => {
  const written = Arr.map(["en-US", "en-GB", "fr-FR"], (locale) =>
    dateFormat(
      { day: "numeric", month: "long", timeZone: "UTC" },
      locale
    ).format(NOON)
  );

  expect(written).toStrictEqual(["November 10", "10 November", "10 novembre"]);
});

it("ranks the first day of a month in French, and no other", () => {
  const long = { day: "numeric", month: "long", weekday: "long" } as const;
  const first = Date.UTC(2027, 0, 1, 12);

  expect([
    formatDate(first, { ...long, locale: "fr-FR", timeZone: "UTC" }),
    formatDate(first, { ...long, locale: "en-US", timeZone: "UTC" }),
    withRank("21 janvier", "fr"),
    withRank("11 janvier", "fr"),
    withRank("1", "fr"),
  ]).toStrictEqual([
    "vendredi 1er janvier",
    "Friday, January 1",
    "21 janvier",
    "11 janvier",
    "1er",
  ]);
});

it("keeps one formatter for each locale and set of options", () => {
  const day = dateFormat({ day: "numeric" }, "en-US");

  expect(dateFormat({ day: "numeric" }, "en-US")).toBe(day);
  expect(dateFormat({ day: "2-digit" }, "en-US")).not.toBe(day);
  expect(dateFormat({ day: "numeric" }, "fr-FR")).not.toBe(day);
});

it("groups a number's thousands", () => {
  expect([
    formatNumber(12_480, "en-US"),
    formatNumber(12_480, "fr-FR"),
  ]).toStrictEqual(["12,480", "12\u202F480"]);
});

it("writes a decimal as it is typed, never grouped", () => {
  expect([
    formatDecimal(1072.5, "en"),
    formatDecimal(1072.5, "fr"),
    formatDecimal("72.0", "fr"),
  ]).toStrictEqual(["1072.5", "1072,5", "72,0"]);
});
