import { describe, expect, it } from "@effect/vitest";
import * as Arr from "effect/Array";

import {
  budgetOf,
  Change,
  changed,
  isSavable,
  isTooFast,
  limitsOf,
  type ProfileDraft,
  suggestedTarget,
} from "../../src/profile/draft.ts";
import { ratesOf } from "../../src/profile/rates.ts";

const now = Date.UTC(2026, 11, 21, 11);

const draft: ProfileDraft = {
  activityLevel: "light",
  birthYear: 1990,
  expecting: false,
  goal: "lose",
  heightCm: 175,
  rateKgPerWeek: 0.5,
  sex: "female",
  skippedMoments: [],
  targetWeightKg: 70,
  weightKg: 75,
};

const after = (...changes: readonly Change[]) =>
  Arr.reduce(changes, draft, (before: ProfileDraft, change) =>
    changed({ change, draft: before })
  );

const gains = (keepsTarget: boolean) =>
  after(Change.Goal({ goal: "gain", keepsTarget, safeRateKgPerWeek: 0.5 }))
    .targetWeightKg;

const loses = (safeRateKgPerWeek: number) =>
  after(Change.Goal({ goal: "lose", keepsTarget: true, safeRateKgPerWeek }))
    .rateKgPerWeek;

const skip = (moment: "breakfast" | "dinner" | "lunch") =>
  Change.Meal({ isEaten: false, moment });

const typed = (field: "birthYear" | "heightCm" | "weightKg", value: number) =>
  after(Change.Figure({ field, value }))[field];

const isSaved = (change: Partial<ProfileDraft>) =>
  isSavable(limitsOf({ draft: { ...draft, ...change }, now }));

describe("what someone says of themselves", () => {
  it("steps back to maintaining for whoever is expecting", () => {
    expect(after(Change.Expecting({ isExpecting: true }))).toMatchObject({
      expecting: true,
      goal: "maintain",
      rateKgPerWeek: 0,
      targetWeightKg: null,
    });
    expect(
      after(
        Change.Expecting({ isExpecting: true }),
        Change.Sex({ sex: "male" })
      ).expecting
    ).toBe(false);
  });

  it("suggests five kilos, never under a healthy weight", () => {
    expect(suggestedTarget(draft)).toBe(70);
    expect(suggestedTarget({ ...draft, weightKg: 60 })).toBe(57);
    expect(suggestedTarget({ ...draft, goal: "gain" })).toBe(80);
    expect(suggestedTarget({ ...draft, goal: "maintain" })).toBeNull();
  });

  it("keeps a target that was chosen only where it is asked to", () => {
    expect([gains(true), gains(false)]).toStrictEqual([70, 80]);
  });

  it("loses no faster than the body holds", () => {
    expect([loses(0.25), loses(0.75)]).toStrictEqual([0.25, 0.5]);
  });

  it("always leaves one meal in the day", () => {
    expect(
      after(skip("breakfast"), skip("lunch"), skip("dinner")).skippedMoments
    ).toStrictEqual(["breakfast", "lunch"]);
    expect(
      after(skip("lunch"), Change.Meal({ isEaten: true, moment: "lunch" }))
        .skippedMoments
    ).toStrictEqual([]);
  });

  it("rounds a year and a height, and keeps the grams of a weight", () => {
    expect([
      typed("birthYear", 1990.4),
      typed("heightCm", 175.5),
      typed("weightKg", 72.4),
    ]).toStrictEqual([1990, 176, 72.4]);
  });
});

describe("what the server would refuse", () => {
  it.each([
    [{}, true],
    [{ birthYear: 2009 }, false],
    [{ birthYear: 2008 }, true],
    [{ expecting: true }, false],
    [{ weightKg: 50 }, false],
    [{ targetWeightKg: 50 }, false],
    [{ targetWeightKg: null }, false],
    [{ goal: "maintain", targetWeightKg: null, weightKg: 50 }, true],
  ] as const)("%j is taken: %s", (change, isTaken) => {
    expect(isSaved(change)).toBe(isTaken);
  });
});

describe("the figures", () => {
  const measured = { adjustKcal: 0, now, usualMovingKcal: null };

  it("give no day while they are half typed", () => {
    expect(
      budgetOf({ ...measured, draft: { ...draft, birthYear: 19 } })
    ).toBeNull();
    expect(budgetOf({ ...measured, draft })?.baseKcal).toBeGreaterThan(1200);
  });

  it("warn past a quarter of what the body spends", () => {
    const fast = { ...draft, rateKgPerWeek: 0.75 };

    expect(isTooFast({ draft: fast, maintenanceKcal: 2000 })).toBe(true);
    expect(isTooFast({ draft: fast, maintenanceKcal: 4000 })).toBe(false);
    expect(
      isTooFast({ draft: { ...fast, goal: "gain" }, maintenanceKcal: 2000 })
    ).toBe(false);
  });

  it("say what each pace costs, and when it arrives", () => {
    const rates = ratesOf({
      draft,
      language: "en",
      locale: "en-US",
      maintenanceKcal: 2000,
      now,
    });

    expect(rates).toMatchObject([
      { detail: "275 fewer calories a day, 14% of your burn", warning: null },
      { detail: "550 fewer calories a day, 28% of your burn", kgPerWeek: 0.5 },
      // The day never goes under what a body needs.
      { detail: "800 fewer calories a day, 40% of your burn" },
    ]);
    expect(rates[2]).toMatchObject({
      aside: "0.75\u00A0kg a week",
      warning: "Too fast",
    });
    expect(rates[0]).toMatchObject({ arrival: "May 31", label: "By May 31" });
  });
});
