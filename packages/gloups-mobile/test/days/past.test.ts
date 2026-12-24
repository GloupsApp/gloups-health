import { expect, it } from "@effect/vitest";
import type { Language } from "@gloups/domain/rules/language";

import { dayLabel } from "../../src/days/past.ts";
import { at, date, timeZone } from "./fixtures.ts";

const label = (day: string, language: Language = "fr") =>
  dayLabel({ date: day, language, time: { date, now: at(12), timeZone } });

it("names the last two days, and dates the ones before", () => {
  expect(label("2026-12-21")).toBe("Aujourd'hui");
  expect(label("2026-12-20")).toBe("Hier");
  expect(label("2026-12-05")).toBe("samedi 5 décembre");
  expect(label("2026-12-05", "en")).toBe("Saturday, December 5");
});
