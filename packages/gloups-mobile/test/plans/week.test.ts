import { describe, expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";

import {
  boxedMoments,
  cellIn,
  dayLabel,
  isBlocked,
  slotKey,
  slotsFrom,
  sundayFrom,
  weekFrom,
} from "../../src/plans/week.ts";

/** A Monday. */
const today = "2026-12-21";

const table = {
  cookDate: "2026-12-22",
  mixed: ["lunch"],
  mode: "daily",
  moment: "breakfast",
  planned: [],
  skipped: [],
  ticked: {},
  today,
} as const;

const on = (said: Partial<Parameters<typeof cellIn>[0]> = {}) => {
  const cell = cellIn({ ...table, ...said });

  return Arr.map(
    Arr.filter(slotsFrom(today), (slot) => cell(slot) === "on"),
    slotKey
  );
};

describe("the days of a week", () => {
  it("are seven, from today, over the end of a month", () => {
    expect(weekFrom("2026-12-29")).toStrictEqual([
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
      "2027-01-04",
    ]);
  });

  it("are named from today, in both languages", () => {
    const en = { language: "en", locale: "en-US", today } as const;
    const fr = { language: "fr", locale: "fr-FR", today } as const;

    expect(
      Arr.map(["2026-12-21", "2026-12-22", "2026-12-23"], dayLabel(en))
    ).toStrictEqual(["today", "tomorrow", "Wednesday 23"]);
    expect(
      Arr.map(["2026-12-21", "2026-12-22", "2026-12-23"], dayLabel(fr))
    ).toStrictEqual(["aujourd'hui", "demain", "mercredi 23"]);
  });

  it("cook on Sunday, which may be today", () => {
    expect(sundayFrom(today)).toBe("2026-12-27");
    expect(sundayFrom("2026-12-27")).toBe("2026-12-27");
  });
});

describe("the table of a week", () => {
  it("starts with the lunches and dinners", () => {
    expect(on()).toHaveLength(14);
    expect(on({ skipped: ["lunch"] })).toHaveLength(7);
  });

  it("closes the moments the clock has left behind, today only", () => {
    const cell = cellIn({ ...table, moment: "snack" });

    expect(cell({ date: today, mealType: "lunch" })).toBe("closed");
    expect(cell({ date: today, mealType: "snack" })).toBe("off");
    expect(cell({ date: today, mealType: "dinner" })).toBe("on");
    expect(cell({ date: "2026-12-22", mealType: "breakfast" })).toBe("off");
  });

  it("shows what is planned, whatever was ticked", () => {
    const slot = { date: "2026-12-23", mealType: "dinner" } as const;

    expect(
      cellIn({ ...table, planned: [slot], ticked: { [slotKey(slot)]: true } })(
        slot
      )
    ).toBe("planned");
  });

  it("keeps what the person ticked and cleared", () => {
    const keys = on({
      ticked: { "2026-12-22:breakfast": true, "2026-12-22:lunch": false },
    });

    expect(keys).toContain("2026-12-22:breakfast");
    expect(keys).not.toContain("2026-12-22:lunch");
  });

  it("boxes nothing before the cooking day, nor a breakfast", () => {
    const batch = cellIn({
      ...table,
      mode: "batch",
      ticked: { "2026-12-23:breakfast": true },
    });
    expect(batch({ date: today, mealType: "dinner" })).toBe("closed");
    expect(batch({ date: "2026-12-22", mealType: "dinner" })).toBe("on");
    expect(batch({ date: "2026-12-23", mealType: "breakfast" })).toBe("closed");

    const mixed = cellIn({ ...table, mode: "mixed" });
    expect(mixed({ date: today, mealType: "lunch" })).toBe("closed");
    expect(mixed({ date: today, mealType: "dinner" })).toBe("on");
  });

  it("boxes what the way of cooking says", () => {
    const { mixed } = table;

    expect(boxedMoments({ mixed, mode: "daily" })).toStrictEqual([]);
    expect(boxedMoments({ mixed, mode: "mixed" })).toStrictEqual(["lunch"]);
    expect(boxedMoments({ mixed, mode: "batch" })).toStrictEqual([
      "lunch",
      "dinner",
      "snack",
    ]);
  });
});

describe("a week that cannot be asked for", () => {
  it.each([
    ["no meal", { boxes: 0, meals: 0, mode: "daily" }, true],
    ["one meal", { boxes: 0, meals: 1, mode: "daily" }, false],
    ["too many meals", { boxes: 0, meals: 22, mode: "daily" }, true],
    ["one box", { boxes: 1, meals: 0, mode: "batch" }, true],
    ["two boxes", { boxes: 2, meals: 0, mode: "batch" }, false],
    ["boxes and no meal", { boxes: 2, meals: 0, mode: "mixed" }, true],
    ["boxes and a meal", { boxes: 2, meals: 1, mode: "mixed" }, false],
  ] as const)("%s", (_, asked, blocked) => {
    expect(isBlocked({ ...asked, hasKitchen: true })).toBe(blocked);
  });

  it("has nothing to cook boxes with", () => {
    expect(
      isBlocked({ boxes: 4, hasKitchen: false, meals: 4, mode: "mixed" })
    ).toBe(true);
    expect(
      isBlocked({ boxes: 0, hasKitchen: false, meals: 4, mode: "daily" })
    ).toBe(false);
  });
});
