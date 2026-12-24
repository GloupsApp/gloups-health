import { describe, expect, it } from "@effect/vitest";
import type { DaySummary } from "@gloups/domain/rules/day";

import { partsOf, readText, walkText } from "../../src/days/activity.ts";
import { at, plain, summary as base } from "./fixtures.ts";

const parts = (summary: Partial<DaySummary> = {}) =>
  partsOf({ ...base, ...summary });

const sum = ({
  adjust,
  bonus,
  delta,
  lifted,
  resting,
  usual,
}: ReturnType<typeof parts>) =>
  resting + usual + delta + adjust + lifted + bonus;

describe("the goal as an addition", () => {
  it("comes to the goal, whatever moved it", () => {
    const day = { budgetKcal: 1870 };
    const thin = parts({ ...day, budgetKcal: 2000 });

    expect(sum(parts(day))).toBe(1870);
    expect(sum(parts({ adjustKcal: -100, budgetKcal: 1770 }))).toBe(1770);
    // The floor lifts a day that would ask for too little.
    expect([thin.lifted, sum(thin)]).toStrictEqual([130, 2000]);
  });
});

describe("what is left to move", () => {
  const profile = {
    activityLevel: "light",
    birthYear: 1990,
    expecting: false,
    goal: "lose",
    heightCm: 170,
    rateKgPerWeek: 0.5,
    sex: "female",
    skippedMoments: [],
    targetWeightKg: 60,
    timeZone: "UTC",
    weightKg: 80,
  } as const;
  const walk = (kcal: number, language: "en" | "fr" = "en") =>
    plain(walkText({ kcal, language, profile }));

  it("is said as a walk, to five minutes", () => {
    expect(walk(1)).toBe("5 min");
    expect(walk(120)).toBe("35 min");
    expect(walk(210)).toBe("1 h");
    expect(walk(330)).toBe("1 h 35 min");
    expect(walk(225, "fr")).toBe("1 h 05");
  });

  it("is not a walk without a weight, nor once it is done", () => {
    expect(walkText({ kcal: 120, language: "en", profile: null })).toBeNull();
    expect(walk(0)).toBeUndefined();
  });
});

describe("when Health was last read", () => {
  const now = at(12);
  const read = (minutes: number | null) =>
    plain(
      readText({
        language: "en",
        locale: "en-US",
        now,
        readAt: minutes === null ? null : now - minutes * 60_000,
      })
    );

  it("is told by its age, then by its date", () => {
    expect(read(null)).toBe("Never read from Apple Health.");
    expect(read(-1)).toBe("Read just now.");
    expect(read(5)).toBe("Read 5 min ago.");
    expect(read(90)).toBe("Read 2 h ago.");
    expect(read(3 * 24 * 60)).toBe("Read on December 18.");
  });
});
