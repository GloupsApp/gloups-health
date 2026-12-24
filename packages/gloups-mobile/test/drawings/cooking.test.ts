import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import { TestClock } from "effect/testing";
import { Locator } from "effect/ui/testing";

import { CookingLoader, CookingRow } from "../../src/drawings/Cooking.ts";
import type { Look } from "../../src/kit/theme.ts";
import {
  bench,
  benchIn,
  labelled,
  phone,
  type Said,
  say,
  withProp,
} from "../kit/bench.ts";
import { type Drawn, framesIn, moves, moving } from "./moves.ts";

const box = (width: number) => ({
  layout: { height: 4, width, x: 0, y: 0 },
});

const loader =
  (lines: readonly [string, ...string[]]) =>
  (h: Look<Said>, said: readonly unknown[]) => [
    h.view.prop("testID", "next").on("press", () => say("next")),
    CookingLoader(h, {
      props: {
        caption: "1 of 4",
        done: said.length,
        lines,
        stepMs: 5000,
        total: 4,
      },
    }),
  ];
const track = withProp("height")(4);
const next = Locator.testId("next");
const shift = (drawn: Drawn) => moves(drawn)[0]?.transform?.value;

layer(phone, { buildPerTest: true })("the cooking loader", (it) => {
  it.effect("says its lines in turn, for as long as it waits", () =>
    Effect.gen(function* () {
      const { play } = yield* bench(loader(["Peeling", "Browning"]));

      yield* play.expect(Locator.text("Peeling...")).toExist();
      yield* TestClock.adjust("2600 millis");
      yield* play.expect(Locator.text("Browning...")).toExist();
      yield* TestClock.adjust("2600 millis");
      yield* play.expect(Locator.text("Peeling...")).toExist();
    })
  );

  it.effect("creeps toward the next step, and never reaches it", () =>
    Effect.gen(function* () {
      const drawn = yield* bench(loader(["Peeling"]));
      expect(moves(drawn)).toHaveLength(0);

      yield* drawn.play.fire(track, "layout", box(100));
      expect(shift(drawn)).toStrictEqual([
        { translateX: expect.closeTo(-78.75, 9) },
      ]);

      yield* drawn.play.fire(next, "press", { x: 0, y: 0 });
      expect(shift(drawn)).toStrictEqual([{ translateX: -75 }]);
      yield* drawn.play.fire(moving, "animationEnd", {});
      expect(shift(drawn)).toStrictEqual([
        { translateX: expect.closeTo(-53.75, 9) },
      ]);
    })
  );
});

const row = (h: Look<Said>) =>
  CookingRow(h, {
    props: {
      delay: 250,
      label: "Evening",
      lines: 2,
      size: 44,
      spoken: "Evening, being prepared",
    },
  });

layer(phone, { buildPerTest: true })("a row still cooking", (it) => {
  it.effect("steams and shines for ever, on the driver alone", () =>
    Effect.gen(function* () {
      const drawn = yield* bench(row);
      const spoken = labelled("Evening, being prepared");
      yield* drawn.play.fire(spoken, "layout", box(300));

      expect(drawn.props(spoken)["accessible"]).toBe(true);
      const loops = Arr.filter(
        moves(drawn),
        ({ transform }) => transform !== undefined
      );
      expect(loops).toHaveLength(5);
      for (const { transform } of loops) {
        expect(transform?.transition.config).toMatchObject({ iterations: -1 });
      }
    })
  );

  it.effect("starts each loop at its turn, from its start", () =>
    Effect.gen(function* () {
      const drawn = yield* bench(row);
      yield* drawn.play.fire(
        labelled("Evening, being prepared"),
        "layout",
        box(300)
      );
      const drivers = moves(drawn);
      const waits = Arr.flatMap(drivers, ({ opacity }) => {
        const { frames = [], iterations = -1 } =
          opacity?.transition.config ?? {};

        return iterations === 1
          ? [Arr.takeWhile(frames, (at) => at === 0).length]
          : [];
      });
      /** How far a loop has come one frame after it shows. */
      const step = (driver: number, wait: number) =>
        drivers[driver]?.transform?.transition.config.frames[
          framesIn(wait) + 1
        ];

      // Two wisps of steam, then the sheen.
      expect(waits).toStrictEqual(Arr.map([250, 950, 250], framesIn));
      expect([step(0, 250), step(2, 950), step(4, 250)]).toStrictEqual([
        expect.closeTo(0.0184, 4),
        expect.closeTo(0.0184, 4),
        expect.closeTo(0.0002, 4),
      ]);
    })
  );

  it.effect("is only a row for whoever asked for less motion", () =>
    Effect.gen(function* () {
      const drawn = yield* benchIn({ reduceMotion: true })(row);
      yield* drawn.play.fire(
        labelled("Evening, being prepared"),
        "layout",
        box(300)
      );

      expect(moves(drawn)).toHaveLength(0);
    })
  );
});
