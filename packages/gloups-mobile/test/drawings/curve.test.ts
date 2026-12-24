import { describe, expect, it as test, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Str from "effect/String";
import { Locator } from "effect/ui/testing";

import {
  dotsAt,
  lineThrough,
  type Point,
} from "../../src/drawings/curve-paths.ts";
import { Curve, type CurveProps } from "../../src/drawings/Curve.ts";
import { bench, phone } from "../kit/bench.ts";

const road = (days: number): readonly Point[] =>
  Arr.makeBy(days, (day) => ({ x: day / 7, y: 100 + Math.sin(day) }));

describe("the paths of the curve", () => {
  test("join the readings, to a hundredth of a point", () => {
    const points = [
      { x: 0, y: 100 / 3 },
      { x: 10, y: 20 },
    ];

    expect(lineThrough(points)).toBe("M0 33.33L10 20");
    expect(dotsAt(points)).toBe("M0 33.33h0M10 20h0");
  });

  test("are empty with no reading, and a point with one", () => {
    expect([lineThrough([]), dotsAt([])]).toStrictEqual(["", ""]);
    expect(lineThrough([{ x: 1, y: 2 }])).toBe("M1 2");
  });

  test("hold every one of 2,000 readings", () => {
    const points = road(2000);

    expect(Str.split("L")(lineThrough(points))).toHaveLength(2000);
    expect(Str.split("h0")(dotsAt(points))).toHaveLength(2001);
  });
});

const plain: CurveProps = {
  goal: null,
  height: 200,
  marker: null,
  readings: road(14),
  trend: road(14),
};

const goal = { earliest: 60, label: "72 kg", latest: 90, x: 80, y: 40 };

const draw = (props: CurveProps) =>
  Effect.map(
    bench((h) => Curve(h, { props })),
    ({ play }) => ({
      all: (tag: string) =>
        Arr.map(play.root.all(Locator.tag(tag)), (node) =>
          "props" in node ? (node.props ?? {}) : {}
        ),
      play,
    })
  );

layer(phone, { buildPerTest: true })("the weight curve", (it) => {
  it.effect("draws the readings and their trend alone without a target", () =>
    Effect.gen(function* () {
      const { all, play } = yield* draw({
        ...plain,
        readings: [
          { x: 0, y: 30 },
          { x: 20, y: 50 },
        ],
        trend: [
          { x: 0, y: 10 },
          { x: 50, y: 90 },
        ],
      });

      // A faint dot for each reading, under the line of what they come to.
      expect(all("svgPath")).toMatchObject([
        { d: "M0 30h0M20 50h0", strokeOpacity: 0.4, strokeWidth: 4.4 },
        { d: "M0 10L50 90", strokeWidth: 2.6 },
      ]);
      expect(all("svgLine")).toHaveLength(0);
      yield* play.expect(Locator.text("72 kg")).toBeAbsent();
    })
  );

  it.effect("leads from the end of the trend to the target", () =>
    Effect.gen(function* () {
      const { all, play } = yield* draw({
        ...plain,
        goal,
        trend: [
          { x: 0, y: 10 },
          { x: 50, y: 90 },
        ],
      });

      expect(all("svgPath")[0]).toMatchObject({ d: "M50 90L60 40L90 40Z" });
      expect(all("svgLine")).toMatchObject([
        { y1: 40, y2: 40 },
        { x1: 50, x2: 80, y1: 90, y2: 40 },
      ]);
      yield* play.expect(Locator.text("72 kg")).toExist();
    })
  );

  it.effect("ends the road where it starts for a target reached today", () =>
    Effect.gen(function* () {
      const { all } = yield* draw({
        ...plain,
        goal: { ...goal, earliest: 50, latest: 50, x: 50 },
        trend: [{ x: 50, y: 40 }],
      });

      expect(all("svgLine")[1]).toMatchObject({
        x1: 50,
        x2: 50,
        y1: 40,
        y2: 40,
      });
    })
  );

  it.effect("keeps the target's label in the plot when its line is not", () =>
    Effect.gen(function* () {
      const above = yield* draw({ ...plain, goal: { ...goal, y: -80 } });
      const below = yield* draw({ ...plain, goal: { ...goal, y: 900 } });
      const bottomOf = ({ play }: typeof above) =>
        play.root.get(Locator.tag("text"));

      expect(bottomOf(above)).toMatchObject({ props: { bottom: 186 } });
      expect(bottomOf(below)).toMatchObject({ props: { bottom: -3 } });
    })
  );

  it.effect("marks a reading with a line under the finger, not at rest", () =>
    Effect.gen(function* () {
      const at = { x: 10, y: 20 };
      const rest = yield* draw({ ...plain, marker: { ...at, kind: "rest" } });
      const read = yield* draw({
        ...plain,
        marker: { ...at, kind: "reading" },
      });
      const ahead = yield* draw({ ...plain, marker: { ...at, kind: "ahead" } });

      expect(rest.all("svgLine")).toHaveLength(0);
      expect(read.all("svgLine")).toMatchObject([{ x1: 10, y2: 200 }]);
      expect(read.all("svgCircle")).toMatchObject([
        { cx: 10, fill: "#e07a35" },
      ]);
      expect(ahead.all("svgCircle")).toMatchObject([
        { fill: "#fffdfa", stroke: "#e07a35" },
      ]);
    })
  );

  // Android would go on showing a marker that is gone.
  it.effect("changes what a group holds, never what the drawing does", () =>
    Effect.gen(function* () {
      const { play } = yield* draw({ ...plain, goal });

      expect(play.root.get(Locator.tag("svg"))).toMatchObject({
        children: [{ tag: "svgG" }],
      });
    })
  );
});
