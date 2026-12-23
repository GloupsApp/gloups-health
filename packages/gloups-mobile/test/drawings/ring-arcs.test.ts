import { describe, expect, it } from "@effect/vitest";
import * as Record from "effect/Record";

import {
  Arcs,
  arcsAt,
  arcsOf,
  dash,
  NONE,
  pointAt,
  RingProps,
} from "../../src/drawings/ring-arcs.ts";
import { lasts } from "../../src/kit/motion.ts";

/** Mid-day: some eaten, some planned, and movement past the usual day. */
const midDay: RingProps = {
  bonus: 0.1,
  cheer: 0,
  consumed: 0.5,
  halo: 0,
  lap: 0.2,
  moved: 1,
  notches: [0.2],
  past: 0,
  planned: 0.25,
  stale: false,
};

const landed = lasts("figure") + 80;

describe("the arcs on their way", () => {
  it.prop(
    "stay within a turn, and end exactly where they go",
    [RingProps, RingProps],
    ([before, after]) => {
      const [from, to] = [arcsOf(before), arcsOf(after)];

      for (let ms = 0; ms <= landed; ms += 50) {
        for (const length of Record.values(arcsAt(from, to, ms))) {
          expect(length).toBeGreaterThanOrEqual(0);
          expect(length).toBeLessThanOrEqual(1);
        }
      }

      expect(arcsAt(from, to, landed)).toStrictEqual(to);
    }
  );

  it("leave one after the other, the day first", () => {
    const to = arcsOf(midDay);
    const early = arcsAt(NONE, to, 30);
    const later = arcsAt(NONE, to, 70);

    expect(early.consumed).toBeGreaterThan(0);
    expect(early).toStrictEqual({ ...NONE, consumed: early.consumed });
    expect(later.bonus).toBeGreaterThan(0);
    expect(later.planned).toBe(0);
  });

  it("are gone at once when nothing is left of them", () => {
    const from = arcsOf(midDay);
    const start = arcsAt(from, { ...from, planned: 0 }, 0);

    expect(start).toStrictEqual({ ...from, planned: 0 });
  });

  it("have no movement to draw on a day no watch followed", () => {
    expect(arcsOf({ ...midDay, moved: null }).moved).toBe(0);
  });
});

describe("an arc", () => {
  it.prop(
    "never goes on past where the circle closes",
    [Arcs.fields.consumed, Arcs.fields.planned],
    ([a, b]) => {
      const start = Math.abs(a) % 1;
      const length = Math.abs(b) % 1;
      const { strokeDasharray, strokeDashoffset } = dash(10, start, length);
      const [drawn = 0, around = 0] = strokeDasharray;

      expect(drawn).toBeGreaterThanOrEqual(0);
      expect(drawn - strokeDashoffset).toBeLessThanOrEqual(around + 1e-9);
    }
  );

  it("is marked from the top, clockwise", () => {
    expect(pointAt(0)).toStrictEqual({
      x: expect.closeTo(74, 9),
      y: expect.closeTo(15, 9),
    });
    expect(pointAt(0.25)).toStrictEqual({
      x: expect.closeTo(133, 9),
      y: expect.closeTo(74, 9),
    });
  });
});
