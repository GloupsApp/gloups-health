import { describe, expect, it } from "@effect/vitest";
import type { DaySummary } from "@gloups/domain/rules/day";
import * as Num from "effect/Number";
import * as Rec from "effect/Record";

import {
  movedNote,
  notchesOf,
  peekText,
  ringLabel,
  ringOf,
  type Said,
} from "../../src/days/ring.ts";
import { at, meal, plain, summary as base } from "./fixtures.ts";

const now = at(12);
const HOUR_MS = 3_600_000;

const said = (summary: Partial<DaySummary> = {}, readAt = now): Said => {
  const day = { ...base, ...summary };

  return {
    language: "en",
    ring: ringOf({ now, readAt, summary: day }),
    summary: day,
  };
};
const drawn = (summary?: Partial<DaySummary>) =>
  Rec.map(said(summary).ring.drawn, (part) =>
    part === null ? null : Num.round(part, 2)
  );

const estimated = {
  activeDoneKcal: 290,
  movingKcal: 410,
  objectiveSource: "estimated",
  untilRaiseKcal: 120,
  usualMovingKcal: 410,
} as const;
/** Someone who burns 2,420 and aims for 1,870. */
const losing = { budgetKcal: 1870 };

const note = (age: number, steps = 8000) =>
  plain(movedNote(said({ steps }, now - age)));

describe("the ring", () => {
  it("draws what was eaten, what is planned, and what the watch added", () => {
    expect(drawn({ plannedKcal: 605 })).toStrictEqual({
      bonus: 0.03,
      consumed: 0.48,
      halo: 0,
      lap: 0.33,
      moved: 1,
      past: 0,
      planned: 0.25,
    });
    expect(drawn({ plannedKcal: 3000 }).planned).toBe(0.52);
  });

  it("draws no movement on a day no watch followed", () => {
    expect(
      drawn({ ...estimated, activeDoneKcal: 0, usualSource: "profile" })
    ).toMatchObject({ bonus: 0, lap: 0, moved: null });
  });

  it("closes its halo at what the day burns, then laps it", () => {
    const over = { ...losing, consumedKcal: 2145, remainingKcal: -275 };
    const past = { ...losing, consumedKcal: 2607, remainingKcal: -737 };

    expect(drawn({ ...over, plannedKcal: 500 })).toMatchObject({
      consumed: 1,
      halo: 0.5,
      past: 0,
      planned: 0,
    });
    expect(drawn(past)).toMatchObject({ halo: 1, past: 0.1 });
  });

  it("draws no halo on a day at the goal, when it burns no more", () => {
    expect(
      drawn({
        budgetKcal: 2000,
        consumedKcal: 2000,
        movingKcal: 200,
        remainingKcal: 0,
        restingKcal: 1800,
        usualMovingKcal: 200,
      }).halo
    ).toBe(0);
  });

  it("draws nothing of a day without a goal", () => {
    expect(
      drawn({ budgetKcal: 0, plannedKcal: 500, usualMovingKcal: 0 })
    ).toMatchObject({ bonus: 0, consumed: 0, planned: 0 });
  });

  it("notches the end of each meal but the last, within the goal", () => {
    const meals = [
      meal({ mealType: "breakfast", hour: 8, totalKcal: 500 }),
      meal({ mealType: "lunch", hour: 13, totalKcal: 700 }),
      meal({ mealType: "dinner", hour: 20, totalKcal: 900 }),
      meal({ mealType: "snack", hour: 22, totalKcal: 100 }),
    ];

    expect(notchesOf({ ...base, budgetKcal: 2000, meals })).toStrictEqual([
      0.25, 0.6,
    ]);
    expect(notchesOf({ ...base, budgetKcal: 0, meals })).toStrictEqual([]);
    expect(notchesOf(base)).toStrictEqual([]);
  });

  it("knows an old reading from a live one", () => {
    expect(said({}, now - HOUR_MS).ring.staleMinutes).toBeNull();
    expect(said({}, now - HOUR_MS - 1).ring.staleMinutes).toBe(60);
    expect(
      ringOf({ now, readAt: null, summary: base }).staleMinutes
    ).toBeNull();
  });
});

describe("the words of the ring", () => {
  it("tell a screen reader how much movement raises the goal", () => {
    expect(ringLabel(said())).toBe(
      "1,270 calories left of your 2,420 calorie daily goal, 320 calories moved of your usual 240"
    );
    expect(ringLabel(said(estimated))).toMatch(
      /290 calories moved of your usual 410\. 120 more calories and your daily goal goes up$/u
    );
    expect(ringLabel(said({ activeDoneKcal: 0, usualSource: "profile" }))).toBe(
      "1,270 calories left of your 2,420 calorie daily goal"
    );
  });

  it("say where a day past the goal stands", () => {
    expect(
      ringLabel(said({ ...losing, consumedKcal: 1990, remainingKcal: -120 }))
    ).toMatch(
      /^1,990 calories eaten, 120 calories over the daily goal, 430 calories left before your burn/u
    );
    expect(
      ringLabel(said({ ...losing, consumedKcal: 2534, remainingKcal: -664 }))
    ).toMatch(/664 calories over the daily goal, 114 calories over your burn/u);
  });

  it("explain the ring while a finger holds it", () => {
    expect(plain(peekText(said()))).toBe(
      "320 cal moved, so 80 cal more to eat."
    );
    expect(plain(peekText(said(estimated)))).toMatch(/120 cal more/u);
    expect(plain(peekText(said({ ...estimated, untilRaiseKcal: 0 })))).toBe(
      "290 cal moved of your usual 410 cal."
    );
    expect(
      plain(peekText(said({ activeDoneKcal: 0, usualSource: "profile" })))
    ).toBe("1,150 cal eaten of a 2,420 cal daily goal.");
  });

  it("say the steps, or how old the reading is", () => {
    expect(note(0)).toBe("8,000 steps");
    expect(note(0, 0)).toBeUndefined();
    expect(note(2 * HOUR_MS)).toBe("read 2 h ago");
  });
});
