import { describe, expect, it } from "@effect/vitest";
import type { DaySummary } from "@gloups/domain/rules/day";
import * as Arr from "effect/Array";

import { usualMeals } from "../../src/days/usual.ts";
import { date, meal, past, planned, summary as base } from "./fixtures.ts";

const mornings = [
  past({ mealType: "breakfast", day: 20 }),
  past({ mealType: "breakfast", day: 19, title: "porridge !" }),
  past({ mealType: "breakfast", day: 18 }),
  past({ mealType: "breakfast", day: 17, title: "Croissant" }),
];
const desserts = Arr.map([20, 19, 18], (day) =>
  past({ mealType: "snack", day: day, title: "Yaourt" })
);

const usual = (
  summary: Partial<DaySummary> = {},
  meals = [...mornings, ...desserts]
) =>
  Arr.map(
    usualMeals({ meals, summary: { ...base, ...summary }, today: date }),
    ({ id }) => id
  );

describe("the usual meal", () => {
  it("is the breakfast of three days at least, as it was the last time", () => {
    expect(usual()).toStrictEqual(["breakfast-20"]);
    expect(usual({}, Arr.drop(mornings, 1))).toStrictEqual([]);
  });

  it("counts days, not meals, and none of today", () => {
    expect(
      usual({}, [
        past({ mealType: "breakfast", day: 21 }),
        past({ mealType: "breakfast", day: 20 }),
        { ...past({ mealType: "breakfast", day: 20 }), id: "again" },
        past({ mealType: "breakfast", day: 19 }),
      ])
    ).toStrictEqual([]);
  });

  it("is not asked once the day has moved on, was planned or was skipped", () => {
    expect(
      usual({ meals: [meal({ mealType: "snack", hour: 7 })] })
    ).toStrictEqual(["breakfast-20"]);
    expect(
      usual({ meals: [meal({ mealType: "lunch", hour: 13 })] })
    ).toStrictEqual([]);
    expect(
      usual({ planned: [planned({ mealType: "breakfast" })] })
    ).toStrictEqual([]);
    expect(usual({ fasted: ["breakfast"] })).toStrictEqual([]);
  });

  it("is the dessert once dinner is in, and until there is one", () => {
    const dinner = meal({ mealType: "dinner", hour: 20 });

    expect(
      usual({ meals: [meal({ mealType: "snack", hour: 16 }), dinner] })
    ).toStrictEqual(["snack-20"]);
    expect(
      usual({ meals: [dinner, meal({ mealType: "snack", hour: 21 })] })
    ).toStrictEqual([]);
    expect(
      usual({ meals: [dinner], planned: [planned({ mealType: "snack" })] })
    ).toStrictEqual([]);
  });
});
