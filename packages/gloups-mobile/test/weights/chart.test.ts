import { describe, expect, it } from "@effect/vitest";
import { DAY_MS } from "@gloups/domain/rules/calendar";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";

import {
  type Chart,
  chartOf,
  curveOf,
  hasCurve,
  periodOf,
  periodsOf,
  type Place,
  placeUnder,
  stepped,
  toldAt,
} from "../../src/weights/chart.ts";
import { timeOf } from "../../src/weights/progress.ts";
import { now, readings, reportOf } from "./reports.ts";

const WIDTH = 300;

const drawn = (
  about: Parameters<typeof reportOf>[0],
  period: number | null = null
): Chart => {
  const chart = chartOf({
    days: period,
    height: 200,
    progress: reportOf(about),
    width: WIDTH,
  });

  if (chart === null) {
    throw new Error("no chart");
  }

  return chart;
};

const idsOf = (days: number) =>
  Arr.map(periodsOf(reportOf({ days })), ({ id }) => id);

describe("the periods", () => {
  it("are those shorter than the road, the longest three, then all of it", () => {
    expect(idsOf(10)).toStrictEqual(["whole"]);
    expect(idsOf(40)).toStrictEqual(["twoWeeks", "month", "whole"]);
    expect(idsOf(400)).toStrictEqual([
      "threeMonths",
      "sixMonths",
      "year",
      "whole",
    ]);
  });

  it("open on the last three months of an old road, and on all of a young one", () => {
    expect(periodOf({ progress: reportOf({ days: 200 }) }).id).toBe(
      "threeMonths"
    );
    expect(periodOf({ progress: reportOf({ days: 40 }) }).id).toBe("whole");
  });

  it("hold the readings of their days only", () => {
    expect(drawn({ days: 60 }, 14).shown).toHaveLength(15);
    expect(drawn({ days: 60 }).shown).toHaveLength(60);
  });
});

describe("the chart", () => {
  it("leaves out what Health knew before the account", () => {
    const old = [{ at: now - 200 * DAY_MS, kg: 90 }, ...readings({ days: 20 })];
    const chart = drawn({ days: 20, weighIns: old });

    expect(chart.shown).toHaveLength(20);
    expect(chart.x(chart.from)).toBe(0);
  });

  it("is not drawn for one reading, nor with no room", () => {
    const one = reportOf({ days: 1 });
    const some = reportOf({ days: 20 });
    const plot = { height: 200, width: WIDTH };

    expect([hasCurve(one), hasCurve(some)]).toStrictEqual([false, true]);
    expect(chartOf({ ...plot, progress: one })).toBeNull();
    expect(chartOf({ ...plot, progress: some, width: 0 })).toBeNull();
  });

  it("gives the road ahead no more room than the readings", () => {
    const chart = drawn({ days: 28 });

    expect(chart.ahead).not.toBeNull();
    expect(chart.x(chart.lastAt)).toBeGreaterThanOrEqual(WIDTH / 2);
    expect(chart.ahead?.until).toBeLessThanOrEqual(chart.to);
  });

  it("has no road ahead when nobody knows when the target comes", () => {
    const chart = drawn({
      days: 28,
      weighIns: readings({ days: 28, perWeek: 0.5 }),
    });

    expect(chart.ahead).toBeNull();
    expect(chart.x(chart.lastAt)).toBe(WIDTH);
    expect(curveOf({ chart, label: String }).goal).toBeNull();
  });

  it("keeps every weight inside the plot, the target included", () => {
    const {
      goal,
      readings: dots,
      trend,
    } = curveOf({
      chart: drawn({ days: 28 }),
      label: (kg) => `${kg} kg`,
    });
    const ys = Arr.map([...dots, ...trend], ({ y }) => y);

    expect(goal?.label).toBe("70 kg");
    expect(
      Arr.filter(
        [goal?.y ?? 0, ...ys],
        (y) => Num.clamp(y, { maximum: 192, minimum: 8 }) !== y
      )
    ).toStrictEqual([]);
  });
});

describe("a finger on the curve", () => {
  const chart = drawn({ days: 28 });
  const at = (days: number) => chart.lastAt - days * DAY_MS;
  const until = chart.ahead?.until ?? 0;

  it("reads the reading nearest to it, and stops at the first", () => {
    expect(placeUnder({ chart, touched: chart.x(at(3)) + 1 })).toStrictEqual({
      at: at(3),
      kind: "reading",
    });
    expect(placeUnder({ chart, touched: -50 })).toStrictEqual({
      at: at(27),
      kind: "reading",
    });
  });

  it("reads whole days on the road ahead, as far as it is drawn", () => {
    const tomorrow = placeUnder({
      chart,
      touched: chart.x(chart.lastAt) + 4.5,
    });

    expect(tomorrow).toStrictEqual({ at: at(-1), kind: "ahead" });
    expect(placeUnder({ chart, touched: WIDTH + 80 })).toStrictEqual({
      at: until,
      kind: "ahead",
    });
  });

  const kgAt = (day: number) => {
    const told = toldAt({ chart, place: { at: day, kind: "ahead" } });

    return told?.kind === "ahead" ? told.kg : null;
  };

  it("tells the reading there, or the weight the road gives that day", () => {
    const reading = toldAt({ chart, place: { at: at(0), kind: "reading" } });
    const ahead = toldAt({ chart, place: { at: at(-1), kind: "ahead" } });

    expect(reading).toMatchObject({ reading: { date: "2026-12-21" } });
    expect(ahead).toMatchObject({ date: "2026-12-22" });
    expect(kgAt(chart.lastAt)).toBeCloseTo(chart.last.smoothedKg);
    expect(kgAt(chart.ahead?.onAt ?? 0)).toBeCloseTo(70);
  });

  it("tells nothing of a reading deleted meanwhile", () => {
    expect(
      toldAt({ chart, place: { at: timeOf("2025-01-01"), kind: "reading" } })
    ).toBeNull();
  });
});

describe("the steps of a screen reader", () => {
  const chart = drawn({ days: 28 });
  const { lastAt } = chart;
  const walk = (steps: readonly (1 | -1)[]) =>
    Arr.reduce(steps, null as Place | null, (place, by) =>
      stepped({ by, chart, place })
    );

  it("go back from the last reading, and stop at the first", () => {
    expect(walk([-1, -1])).toStrictEqual({
      at: lastAt - 2 * DAY_MS,
      kind: "reading",
    });
    expect(walk(Arr.makeBy(60, () => -1 as const))).toStrictEqual({
      at: chart.from,
      kind: "reading",
    });
  });

  it("go on down the road ahead a week at a time, and come back", () => {
    expect(walk([1])).toStrictEqual({ at: lastAt + 7 * DAY_MS, kind: "ahead" });
    expect(walk([1, -1])).toStrictEqual({ at: lastAt, kind: "reading" });
    expect(walk(Arr.makeBy(60, () => 1 as const))).toStrictEqual({
      at: chart.ahead?.until,
      kind: "ahead",
    });
  });

  it("stay on the last reading with no road ahead", () => {
    const plain = drawn({
      days: 28,
      weighIns: readings({ days: 28, perWeek: 0.5 }),
    });

    expect(stepped({ by: 1, chart: plain, place: null })).toStrictEqual({
      at: plain.lastAt,
      kind: "reading",
    });
  });
});
