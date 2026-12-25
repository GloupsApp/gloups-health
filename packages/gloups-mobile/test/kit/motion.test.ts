import * as Animation from "@effect/ui-native/kit/Animation";
import { describe, expect, it as test, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import * as Num from "effect/Number";
import { TestClock } from "effect/testing";
import { Locator } from "effect/ui/testing";

import { AnimatedNumber } from "../../src/kit/AnimatedNumber.ts";
import {
  lasts,
  makeRoom,
  ROWS,
  spring,
  springAt,
} from "../../src/kit/motion.ts";
import type { Look } from "../../src/kit/theme.ts";
import { bench, benchIn, phone, type Said, say } from "./bench.ts";

const still = { reduceMotion: true };
const moving = { reduceMotion: false };

describe("a spring", () => {
  // The old app gave a spring as a ratio and a duration, which the driver
  // takes as a stiffness and a damping: 2 pi / 0.52 s, squared.
  test("bounces as it did before", () => {
    const { config } = spring(moving, "settle");

    expect(config).toMatchObject({
      damping: expect.closeTo(19.33, 1),
      stiffness: expect.closeTo(146, 0),
    });
  });

  test("starts at 0, passes 1 a little and ends on it, at rest", () => {
    const path = Arr.makeBy(101, (at) =>
      springAt("settle", (at / 100) * lasts("settle"))
    );

    const highest = Arr.max(path, Num.Order);

    expect(path[0]).toBe(0);
    expect(highest).toBeGreaterThan(1);
    expect(highest).toBeLessThan(1.03);
    expect(Math.abs(1 - (path[99] ?? 0))).toBeLessThan(0.005);
    expect(path[100]).toBe(1);
  });

  test("does not move for whoever asked for less motion", () => {
    expect(spring(still, "press")).toBe(Animation.immediate);
    expect(makeRoom(still)).toStrictEqual([]);
    expect(makeRoom(moving)).toHaveLength(1);
  });
});

// A photo sent to be read closed the camera and added a row to Today, in one
// commit: with a `delete` here, the app stopped on iOS each time.
test("rows never animate what leaves, or a screen closing with one ends the app", () => {
  expect(ROWS).not.toHaveProperty("delete");
});

const figure = (h: Look<Said>, said: readonly unknown[]) => [
  h.view.prop("testID", "more").on("press", () => say("more")),
  AnimatedNumber(h, {
    props: { value: said.length === 0 ? 100 : 200 },
    view: ({ shown }) => h.text.prop("testID", "n").children(`${shown}`),
  }),
];

layer(phone, { buildPerTest: true })("a figure that runs", (it) => {
  const n = Locator.testId("n");
  const more = Locator.testId("more");

  it.effect("passes the figures between, and ends on the new one", () =>
    Effect.gen(function* () {
      const { play } = yield* bench(figure);
      yield* play.fire(more, "press", { x: 0, y: 0 });
      yield* play.expect(n).toHaveText("100");
      yield* TestClock.adjust("300 millis");
      yield* play.expect(n).toHaveText(/^1[1-9]\d$/u);
      yield* TestClock.adjust("2 seconds");
      yield* play.expect(n).toHaveText("200");
    })
  );

  it.effect("jumps there for whoever asked for less motion", () =>
    Effect.gen(function* () {
      const { play } = yield* benchIn({ reduceMotion: true })(figure);
      yield* play.fire(more, "press", { x: 0, y: 0 });
      yield* play.expect(n).toHaveText("200");
    })
  );
});
