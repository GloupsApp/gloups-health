import { describe, expect, it } from "@effect/vitest";

import {
  boxedDays,
  countdown,
  dishCount,
  duration,
  span,
  type Step,
  storageDays,
  timelineOf,
} from "../../src/plans/batch.ts";
import { session } from "./session.ts";

const en = { language: "en", locale: "en-US" } as const;
const fr = { language: "fr", locale: "fr-FR" } as const;

const step = (minutes: number, passive = false): Step => ({
  appliance: null,
  minutes,
  passive,
  recipe: null,
  text: `${minutes}`,
});

const lunches = (days: number) =>
  Array.from({ length: days }, (_, at) => ({
    date: `2026-12-2${at + 1}`,
    mealType: "lunch" as const,
  }));

describe("a session read over", () => {
  it("counts the dishes as the server does", () => {
    expect(dishCount([])).toBe(0);
    expect(dishCount(lunches(3))).toBe(1);
    expect(dishCount(lunches(4))).toBe(2);
    expect(
      dishCount([
        ...lunches(4),
        { date: "2026-12-21", mealType: "snack" },
        { date: "2026-12-21", mealType: "breakfast" },
      ])
    ).toBe(3);
  });

  it("says how long it takes", () => {
    expect(duration(45, en)).toBe("45\u00A0min");
    expect(duration(120, en)).toBe("2\u00A0h");
    expect(duration(90, en)).toBe("1\u00A0h\u00A030\u00A0min");
  });

  it("says which days a storage serves", () => {
    expect(span(["2026-12-22"], en)).toBe("Tue");
    expect(span(["2026-12-21", "2026-12-23"], en)).toBe("Mon to Wed");
    expect(span(["2026-12-21", "2026-12-23"], fr)).toBe("lun. à mer.");
  });

  it("sorts the boxes by day and by storage", () => {
    expect(storageDays(session.boxes)).toStrictEqual({
      freezer: ["2026-12-25"],
      fridge: ["2026-12-22"],
    });
    expect(boxedDays(session)).toMatchObject([
      {
        boxes: [
          { dish: { title: "Chili" }, mealType: "lunch" },
          { dish: { title: "Roast chicken" }, mealType: "dinner" },
        ],
        date: "2026-12-22",
      },
      { boxes: [{ dish: { title: "Chili" } }], date: "2026-12-25" },
    ]);
  });
});

describe("a session cooked", () => {
  it("puts the short steps while the long one cooks", () => {
    expect(
      timelineOf([step(5), step(40, true), step(10), step(35), step(10)])
    ).toStrictEqual({
      minutes: 60,
      runs: [
        { during: false, steps: [0, 1] },
        { during: true, steps: [2, 3] },
        { during: false, steps: [4] },
      ],
    });
  });

  it("ends with what still cooks", () => {
    expect(timelineOf([step(40, true), step(10)]).minutes).toBe(40);
    expect(timelineOf([]).minutes).toBe(0);
  });

  it("counts down to nothing, never below", () => {
    expect([countdown(65_000), countdown(400), countdown(-9)]).toStrictEqual([
      "1:05",
      "0:01",
      "0:00",
    ]);
  });
});
