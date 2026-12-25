import { describe, expect, it as test, layer } from "@effect/vitest";
import type { Progress } from "@gloups/domain/rules/progress";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";
import { Locator } from "effect/ui/testing";

import {
  barHeight,
  hasMacros,
  Macros,
} from "../../src/weights/components/Macros.ts";
import { Week } from "../../src/weights/components/Week.ts";
import { hasWhy, Why } from "../../src/weights/components/Why.ts";
import { phone } from "../cards/phone.ts";
import { bench, labelled } from "../kit/bench.ts";
import { now, plain, reportOf } from "./reports.ts";

const base = reportOf({ days: 28 });
const day = (date: string, kcal: number | null, moved = 0) => ({
  budgetKcal: 2000,
  carbG: 200,
  complete: true,
  consumedKcal: kcal ?? 0,
  date,
  fatG: 60,
  fiberG: 20,
  logged: kcal !== null,
  movedBonusKcal: moved,
  proteinG: 90,
});

/** A Wednesday, with two days written and four ahead. */
const wednesday: Progress = {
  ...base,
  month: [day("2026-12-23", 2300, 120)],
  week: {
    averageKcal: 1800,
    budgetKcal: 2000,
    days: [
      day("2026-12-21", 1800),
      day("2026-12-22", null),
      day("2026-12-23", 2300, 120),
      ...Arr.map(["24", "25", "26", "27"], (of) => day(`2026-12-${of}`, null)),
    ],
  },
};
const recap: NonNullable<Progress["recap"]> = {
  averageKcal: 2250,
  budgetKcal: 2000,
  completeDays: 6,
  hungryEvenings: 2,
  loggedDays: 6,
  previous: [-0.4, null, 0.2],
  strength: "protein_best",
  suggestion: "over_budget",
  suggestionMoment: "snack",
  trendDeltaKg: -0.6,
  weekOf: "2026-12-14",
};

const week = (report: Progress) =>
  Effect.map(
    bench((h) => Week(h, { props: { report } })),
    (drawn) => ({ ...drawn, words: () => plain(drawn.play.root.text()) })
  );

layer(phone(), { buildPerTest: true })("the week", (it) => {
  it.effect("draws the days that came, and says them in one go", () =>
    Effect.gen(function* () {
      const { play, words } = yield* week(wednesday);

      expect(words()).toContain(
        "On average 1,800 cal a day, goal 2,000 cal. 2 days logged out of 3."
      );
      expect(words()).toContain("+ 120 cal earned by moving1 day above");
      yield* play
        .expect(
          labelled(
            "This week's calories, daily goal 2,000 calories: Monday 1,800 calories, Tuesday nothing logged, Wednesday 2,300 calories, above the daily goal"
          )
        )
        .toExist();
      yield* play.expect(Locator.text("Week summary")).toBeAbsent();
    })
  );

  it.effect("waits for a first meal", () =>
    Effect.gen(function* () {
      const { words } = yield* week({
        ...base,
        week: { ...base.week, averageKcal: 0 },
      });

      expect(words()).toBe("Your week takes shape with your first meal.");
    })
  );

  it.effect("keeps the week before one press away, and back", () =>
    Effect.gen(function* () {
      const { play, words } = yield* week({ ...wednesday, recap });
      yield* play.fire(Locator.text("Week summary"), "press", { x: 0, y: 0 });
      const read = words();
      yield* play.expect(labelled("Calculations and sources")).toExist();
      yield* play.fire(Locator.text("This week"), "press", { x: 0, y: 0 });

      expect(read).toContain("Your week of Dec 146 days out of 7");
      expect(read).toContain("\u22120.6 kg on your average weight");
      expect(read).toContain("goal 2,000 cal. 2 hungry evenings.");
      expect(read).toContain(
        "The highlight: your best protein week of the month."
      );
      expect(read).toContain("Try: your snack weighs the most");
      expect(read).toContain("Weeks before: \u22120.4 kg · +0.2 kg");
      expect(words()).toContain("On average");
    })
  );

  it.effect("opens on the week before each Monday, with no way back", () =>
    Effect.gen(function* () {
      const { play, words } = yield* week({
        ...base,
        recap: { ...recap, completeDays: 3 },
      });

      expect(words()).toContain("Too few days logged for a summary.");
      expect(words()).not.toContain("The highlight");
      yield* play.expect(Locator.text("This week")).toBeAbsent();
    })
  );
});

const height = (consumedKcal: number, logged = true) =>
  barHeight({ consumedKcal, logged }, 2100);

describe("a bar", () => {
  test("stands at the objective, over it, or low for a day with nothing", () => {
    expect([
      height(2100),
      height(2450),
      height(1050),
      height(9000),
      height(10),
      height(0, false),
    ]).toStrictEqual([60, 70, 30, 84, 3, 8]);
    expect(barHeight({ consumedKcal: 2000, logged: true }, 0)).toBe(3);
  });
});

const targets = { carbG: 200, fatG: 0, fiberG: 30, proteinG: 100 };

layer(phone(), { buildPerTest: true })("the macros", (it) => {
  it.effect("average the days written since the account was made", () =>
    Effect.gen(function* () {
      const report = {
        ...base,
        month: [
          day("2026-11-20", 9000),
          ...Arr.makeBy(20, (index) =>
            day(
              `2026-12-${Str.padStart(2, "0")(String(index + 1))}`,
              index > 17 ? 1900 : null
            )
          ),
        ],
        startedOn: "2026-12-01",
      };
      const { play, press } = yield* bench((h) =>
        Macros(h, { props: { report, targets } })
      );
      const words = () => plain(play.root.text());

      expect(hasMacros(report)).toBe(true);
      expect(hasMacros(base)).toBe(false);
      expect(words()).toContain("7 days20 days");
      expect(words()).toContain("Protein90 / 100 g");
      expect(words()).toContain("Fat60 / 0 g");
      expect(words()).not.toContain("Calories, day by day");
      yield* press("20 days");
      expect(words()).toContain("Calories, day by daygoal 2,000 cal");
    })
  );
});

const why = (report: Partial<Progress>) =>
  Effect.map(
    bench((h) => Why(h, { props: { now, report: { ...base, ...report } } })),
    (drawn) => ({ ...drawn, words: () => plain(drawn.play.root.text()) })
  );
const balance = {
  eatenKcal: 1800,
  expectedKgPerWeek: -0.3,
  nextReview: "2027-01-04",
  observedKgPerWeek: -0.05,
  spentKcal: 2100,
};

layer(phone(), { buildPerTest: true })("the why", (it) => {
  it.effect("sums the day up, and explains a scale that disagrees", () =>
    Effect.gen(function* () {
      const { play, words } = yield* why({ balance });
      const link = Locator.text("Why?");
      const closed = words();
      yield* play.fire(link, "press", { x: 0, y: 0 });

      expect(closed).toContain(
        "2,100cal burned\u22121,800cal eaten=300cal under"
      );
      expect(closed).toContain(
        "Expected \u22120.3 kg a week, your scale says \u22120.1 kg a week."
      );
      expect(closed).not.toContain("Your body probably");
      expect(words()).toContain(
        "Your body probably burns a little less than expected. The next adjustment, on January 4, will take it into account."
      );
    })
  );

  it.effect("says when the scale agrees, or has not said yet", () =>
    Effect.gen(function* () {
      const agrees = yield* why({
        balance: { ...balance, observedKgPerWeek: -0.35 },
      });
      const silent = yield* why({
        balance: { ...balance, eatenKcal: 2200, observedKgPerWeek: null },
      });

      expect(agrees.words()).toContain("your scale agrees.");
      yield* agrees.play.expect(Locator.text("Why?")).toBeAbsent();
      expect(silent.words()).toContain("100cal over");
      expect(silent.words()).toContain("Expected: \u22120.3 kg a week.");
    })
  );

  it.effect("tells the hungry evenings, and what photos get wrong", () =>
    Effect.gen(function* () {
      const { words } = yield* why({
        balance: null,
        corrections: { bias: 0.18, count: 12, spread: 0.2 },
        hunger: { answered: 9, factor: "protein", hungry: 3 },
      });

      expect(words()).toBe(
        "Hungry in the evening 3 times out of 9, on days short on protein.Photos overestimate your portions by about 18%. Gloups takes it into account."
      );
      expect(hasWhy(base)).toBe(false);
    })
  );
});
