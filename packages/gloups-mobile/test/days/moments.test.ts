import { describe, expect, it } from "@effect/vitest";
import type { DaySummary } from "@gloups/domain/rules/day";
import * as Arr from "effect/Array";

import {
  isEveningOpen,
  type Moment,
  pastMoments,
  todayMoments,
} from "../../src/days/moments.ts";
import {
  meal,
  past,
  planned,
  reading,
  summary as base,
  timeZone,
} from "./fixtures.ts";

type Asked = Omit<Parameters<typeof todayMoments>[0], "summary"> & {
  readonly summary: Partial<DaySummary>;
};

const said = (moments: readonly Moment[]) =>
  Arr.map(
    moments,
    ({ absent, mealType, meals, planned: plans, readings, usual }) =>
      Arr.join(
        [
          mealType,
          ...Arr.map(readings, ({ id }) => id),
          ...Arr.map(plans, ({ title }) => title),
          ...Arr.map(usual, ({ title }) => title),
          ...Arr.fromNullishOr(absent),
          ...Arr.map(meals, ({ id }) => id),
        ],
        " "
      )
  );

const today = ({ summary, ...asked }: Partial<Asked> = {}) =>
  said(
    todayMoments({
      hour: 9,
      readings: [],
      returning: true,
      skipped: [],
      timeZone,
      usual: [],
      ...asked,
      summary: { ...base, ...summary },
    })
  );

const read = (summary: Partial<DaySummary>, skipped: Asked["skipped"] = []) =>
  said(
    pastMoments({
      readings: [],
      skipped,
      summary: { ...base, ...summary },
      timeZone,
    })
  );

describe("the moments of today", () => {
  it("read latest first, a planned meal in its own moment", () => {
    expect(
      today({
        summary: {
          meals: [
            meal({ mealType: "breakfast", hour: 8 }),
            meal({ mealType: "lunch", hour: 13 }),
          ],
          planned: [
            planned({ mealType: "lunch", title: "Dessert" }),
            planned({ mealType: "snack", title: "Pomme" }),
            planned({ mealType: "dinner" }),
          ],
        },
      })
    ).toStrictEqual([
      "dinner Lentilles",
      "snack Pomme",
      "lunch Dessert lunch-13",
      "breakfast breakfast-8",
    ]);
  });

  it("put the usual dessert above dinner, not into the afternoon's snacks", () => {
    expect(
      today({
        summary: {
          meals: [
            meal({ mealType: "snack", hour: 16 }),
            meal({ mealType: "dinner", hour: 20 }),
          ],
        },
        usual: [past({ mealType: "snack", day: 20, title: "Yaourt" })],
      })
    ).toStrictEqual(["snack Yaourt", "dinner dinner-20", "snack snack-16"]);
  });

  it("keep the place of a meal that did not happen", () => {
    const eaten = { meals: [meal({ mealType: "lunch", hour: 13 })] };

    expect(today({ hour: 23, summary: eaten })).toStrictEqual([
      "dinner missing",
      "lunch lunch-13",
      "breakfast missing",
    ]);
    expect(
      today({ hour: 23, skipped: ["breakfast"], summary: eaten })
    ).toStrictEqual(["dinner missing", "lunch lunch-13"]);
    expect(
      today({ summary: { ...eaten, fasted: ["breakfast"] } })
    ).toStrictEqual(["lunch lunch-13", "breakfast fasted"]);
    expect(
      today({
        hour: 23,
        summary: { ...eaten, planned: [planned({ mealType: "dinner" })] },
      })
    ).toContain("dinner Lentilles missing");
  });

  it("miss nothing on the first day, nor before its hour", () => {
    expect(today({ hour: 23, returning: false })).toStrictEqual([]);
    expect(today({ hour: 10 })).toStrictEqual([]);
    expect(today({ hour: 11 })).toStrictEqual(["breakfast missing"]);
  });

  it("hold a plate being read where the meal will be", () => {
    const foods = reading({
      hour: 13,
      aim: { _tag: "MoreFoods", text: "a yogurt" },
      id: "more",
    });

    expect(
      today({
        hour: 16,
        readings: [reading({ hour: 8 }), reading({ hour: 13 }), foods],
        summary: { meals: [meal({ mealType: "lunch", hour: 12 })] },
      })
    ).toStrictEqual(["lunch r-13 lunch-12", "breakfast r-8"]);
  });
});

describe("the moments of a past day", () => {
  it("keep a place for every main one", () => {
    expect(
      read({ meals: [meal({ mealType: "snack", hour: 16 })] })
    ).toStrictEqual([
      "dinner missing",
      "snack snack-16",
      "lunch missing",
      "breakfast missing",
    ]);
  });

  it("leave out one usually gone without, unless it was said that day", () => {
    const skipped = ["breakfast"] as const;

    expect(
      read({ meals: [meal({ mealType: "lunch", hour: 13 })] }, skipped)
    ).toStrictEqual(["dinner missing", "lunch lunch-13"]);
    expect(
      read(
        {
          fasted: ["breakfast"],
          meals: [meal({ mealType: "lunch", hour: 13 })],
        },
        skipped
      )
    ).toStrictEqual(["dinner missing", "lunch lunch-13", "breakfast fasted"]);
  });
});

describe("the evening", () => {
  const meals = [meal({ mealType: "lunch", hour: 13 })];

  it("is a question late in the day, with room left and nothing decided", () => {
    const open = (summary: Partial<DaySummary>, hour = 18) =>
      isEveningOpen({ hour, summary: { ...base, meals, ...summary } });

    expect(open({})).toBe(true);
    expect(open({}, 15)).toBe(false);
    expect(open({ meals: [] })).toBe(false);
    expect(open({ remainingKcal: 149 })).toBe(false);
    expect(open({ planned: [planned({ mealType: "dinner" })] })).toBe(false);
    expect(
      open({ meals: [...meals, meal({ mealType: "dinner", hour: 19 })] })
    ).toBe(false);
  });
});
