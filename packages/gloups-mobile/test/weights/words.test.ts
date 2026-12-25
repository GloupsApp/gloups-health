import { describe, expect, it } from "@effect/vitest";
import type { Progress } from "@gloups/domain/rules/progress";
import * as Arr from "effect/Array";

import { chartOf } from "../../src/weights/chart.ts";
import { headlineOf, sinceLabel } from "../../src/weights/headline.ts";
import { curveLabel, readout, spokenValue } from "../../src/weights/words.ts";
import { now, plain, readings, reportOf } from "./reports.ts";

const pace = (perWeek: number, kg?: number) =>
  reportOf({
    days: 28,
    weighIns: readings({
      days: 28,
      perWeek,
      ...(kg !== undefined && { kg }),
    }),
  });

const titleOf = (report: Progress) =>
  plain(headlineOf({ language: "en", report }).title);
const lineOf = (report: Progress) =>
  plain(headlineOf({ language: "en", report }).line ?? "");

describe("the headline", () => {
  it("says why no date is given, in the words of each case", () => {
    expect(
      Arr.map(
        [
          reportOf({ days: 2 }),
          pace(-0.5, 68),
          pace(0),
          pace(0.5),
          reportOf({ days: 28, profile: null }),
          reportOf({ days: 1, profile: null, weighIns: [] }),
        ],
        titleOf
      )
    ).toStrictEqual([
      "1 more weigh-in to draw your path",
      "Target weight reached",
      "A plateau, for now",
      "Your weight is going up 0.5 kg a week",
      "Steady",
      "No weigh-in yet",
    ]);
  });

  it("says of a plateau only what holds for a loss and for a gain", () => {
    expect(lineOf(pace(0))).toBe(
      "Your weight has not moved much lately. Water can hide a small change."
    );
  });

  it("tells a weight that drifts from one that holds", () => {
    const drifting = reportOf({ days: 28, profile: null });
    const still = reportOf({
      days: 28,
      profile: null,
      weighIns: readings({ days: 28, perWeek: 0 }),
    });

    expect(lineOf(drifting)).toBe(
      "Your weight is drifting \u22120.5 kg a week."
    );
    expect(lineOf(still)).toBe("Your weight is holding, as planned.");
  });

  it("counts the road in days, then weeks, then months", () => {
    expect(
      Arr.map([0, 1, 13, 14, 89, 90], (days) =>
        plain(sinceLabel({ days, language: "en" }) ?? "")
      )
    ).toStrictEqual([
      "",
      "1 day",
      "13 days",
      "2 weeks",
      "13 weeks",
      "3 months",
    ]);
  });
});

describe("the words of the curve", () => {
  const progress = reportOf({ days: 28 });
  const chart = chartOf({ days: 14, height: 200, progress, width: 300 });
  const reading = {
    kind: "reading",
    reading: { date: "2026-12-21", kg: 73.1, smoothedKg: 73.4 },
  } as const;
  const ahead = { date: "2027-12-28", kg: 72.9, kind: "ahead" } as const;

  it("say what it covers, and how far the weight went", () => {
    expect(plain(curveLabel({ chart, language: "en", now }))).toBe(
      "Weight curve, two weeks. Average weight 73.3 kilos, \u22121.0 kilos since December 7."
    );
    expect(plain(curveLabel({ chart: null, language: "fr", now }))).toBe(
      "Courbe de poids"
    );
  });

  it("read a place, short on the screen and in full aloud", () => {
    expect(plain(readout({ language: "en", told: reading }))).toBe(
      "Dec 21 · weigh-in 73.1 kg · average 73.4 kg"
    );
    expect(plain(readout({ language: "en", told: ahead }))).toBe(
      "Dec 28 · projected 72.9 kg"
    );
    expect(plain(spokenValue({ language: "en", now, told: reading }))).toBe(
      "December 21, weigh-in 73.1 kilos, average weight 73.4 kilos"
    );
    expect(plain(spokenValue({ language: "en", now, told: ahead }))).toBe(
      "December 28, 2027, projected 72.9 kilos"
    );
  });
});
