import { unknownBody } from "@gloups/domain/Body/Body.state";
import { emptyDay } from "@gloups/domain/Day/Day.state";
import { addDays, daysBetween } from "@gloups/domain/rules/calendar";
import type { DayPoint } from "@gloups/domain/rules/progress";
import * as Arr from "effect/Array";
import * as Str from "effect/String";
import { describe, expect, it } from "vitest";

import {
  askAbout,
  factsOf,
  monthsUntil,
  progressOn,
  tally,
  weekOf,
} from "../../src/coach/compass.ts";

/** A Wednesday. */
const today = "2026-12-23";

const point = (said: Partial<DayPoint> & Pick<DayPoint, "date">): DayPoint => ({
  budgetKcal: 2000,
  carbG: 0,
  complete: true,
  consumedKcal: 1900,
  fatG: 0,
  fiberG: 0,
  logged: true,
  movedBonusKcal: 0,
  proteinG: 100,
  ...said,
});

/** The last thirty days, whose weekends go over by `over`. */
const month = (over: number) =>
  Array.from({ length: 30 }, (_, index) => {
    const day = addDays(today, index - 29);
    const isWeekend = daysBetween("2026-11-02", day) % 7 >= 5;

    return point({ consumedKcal: 1900 + (isWeekend ? over : 0), date: day });
  });

const facts = (said: Partial<Parameters<typeof factsOf>[0]["progress"]>) =>
  factsOf({
    language: "en",
    progress: {
      consistency: { logged: 12, of: 14 },
      month: [],
      startedOn: "2026-12-01",
      trend: null,
      ...said,
    },
    today,
  });

/** Its spaces do not break, which the words here do not show. */
const plain = (text: string | null) =>
  Str.replaceAll(text ?? "", "\u00A0", " ");

const lever = {
  kind: "protein",
  target: 90,
  title: "90 g of protein",
  weekOf: "2026-12-21",
} as const;

/** The question about the challenge, as things are. */
const ask = (said: Partial<Parameters<typeof askAbout>[0]>) =>
  askAbout({ language: "en", lever: null, week: null, ...said }).text;

describe("the challenge of the week", () => {
  it("counts the days kept, and leaves today open", () => {
    const week = weekOf({
      lever,
      month: [
        point({ date: "2026-12-21" }),
        point({ date: "2026-12-22", proteinG: 80 }),
        point({ date: today, proteinG: 10 }),
      ],
      today,
    });
    expect(week).toStrictEqual([
      "kept",
      "missed",
      "ahead",
      "ahead",
      "ahead",
      "ahead",
      "ahead",
    ]);
    expect(tally(week ?? [])).toStrictEqual({ kept: 1, passed: 2 });
  });

  it("is none once its week is over", () => {
    expect(
      weekOf({ lever: { ...lever, weekOf: "2026-12-14" }, month: [], today })
    ).toBeNull();
  });

  it("brings the question that fits it", () => {
    expect(ask({ lever, week: ["kept"] })).toMatch(/How am I doing/u);
    expect(ask({ lever })).toBe(
      'Do we keep "90 g of protein" as this week\'s challenge, or change it?'
    );
    expect(ask({})).toMatch(/Suggest a challenge/u);
  });
});

describe("the figures behind it", () => {
  it("say the trend and the days logged, once there are some", () => {
    expect(
      Arr.map(
        facts({
          trend: { kg: 72, rateErrorKg: 0, ratePerWeekKg: -0.42 },
        }).tiles,
        ({ label, value }) => plain(`${value}, ${label}`)
      )
    ).toStrictEqual(["\u22120.4 kg, a week", "12 of 14, days logged"]);
    expect(facts({ startedOn: "2026-12-22" }).tiles).toStrictEqual([]);
  });

  it("set the weekend against the week when they differ", () => {
    expect(plain(facts({ month: month(400) }).weekendGap)).toBe(
      "+400 cal a day"
    );
    expect(plain(facts({ month: month(-400) }).weekendGap)).toBe(
      "\u2212400 cal a day"
    );
    expect(facts({ month: month(99) }).weekendGap).toBeNull();
    expect(facts({ month: month(400).slice(-6) }).weekendGap).toBeNull();
  });
});

describe("what they are read from", () => {
  it("is six weeks of months", () => {
    expect(monthsUntil("2026-12-23")).toStrictEqual(["2026-11", "2026-12"]);
    expect(monthsUntil("2027-03-05")).toStrictEqual([
      "2027-01",
      "2027-02",
      "2027-03",
    ]);
  });

  it("takes today from the day, which the months follow late", () => {
    const { month: days } = progressOn({
      body: unknownBody,
      books: [
        { date: today, fasted: [], hunger: null, meals: [] },
        {
          date: "2026-12-22",
          fasted: [],
          hunger: null,
          meals: [
            {
              carbG: 1,
              eatenAt: 0,
              fatG: 1,
              fiberG: 1,
              foods: [],
              id: "m-1",
              mealType: "lunch",
              photos: [],
              proteinG: 1,
              source: "manual",
              title: "Soup",
              totalKcal: 300,
              unsure: false,
            },
          ],
        },
      ],
      day: emptyDay,
      now: Date.parse(`${today}T12:00:00Z`),
      today,
    });
    expect(
      Arr.map(days.slice(-2), ({ consumedKcal }) => consumedKcal)
    ).toStrictEqual([300, 0]);
  });
});
