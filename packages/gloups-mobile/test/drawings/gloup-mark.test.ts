import { expect, layer } from "@effect/vitest";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";

import { GloupMark } from "../../src/drawings/GloupMark.ts";
import type { Look } from "../../src/kit/theme.ts";
import { bench, benchIn, phone, type Said } from "../kit/bench.ts";
import { framesIn, moves, moving } from "./moves.ts";

const mark = (enter: boolean) => (h: Look<Said>) =>
  GloupMark(h, { props: { enter, size: 46 } });

layer(phone, { buildPerTest: true })("the Gloup", (it) => {
  it.effect("hops once as it enters, then stands", () =>
    Effect.gen(function* () {
      const drawn = yield* bench(mark(true));
      const poses = yield* Effect.forEach(
        Arr.range(1, 5),
        () =>
          Effect.tap(
            Effect.sync(() => moves(drawn)[0]?.transform?.value),
            () => drawn.play.fire(moving, "animationEnd", {})
          ),
        { concurrency: 1 }
      );
      const heights = Arr.map(poses, (pose) => pose?.[2]?.["scaleY"]);

      // Standing is where it stays: nothing follows.
      yield* drawn.play.expectIgnored();
      expect(heights).toStrictEqual([0.88, 1.08, 0.92, 1.02, 1]);
      // At its highest: six points up, and taller by its feet.
      expect(poses[1]?.[0]).toStrictEqual({
        translateY: expect.closeTo(-7.84, 9),
      });
      expect(poses[4]?.[0]).toStrictEqual({ translateY: 0 });
    })
  );

  it.effect("lets the screen settle before it hops, and only then", () =>
    Effect.gen(function* () {
      const drawn = yield* bench(mark(true));
      const waits = () => {
        const frames =
          moves(drawn)[0]?.transform?.transition.config.frames ?? [];

        return Arr.takeWhile(frames, (at) => at === 0).length - 1;
      };

      expect(waits()).toBe(framesIn(250));
      yield* drawn.play.fire(moving, "animationEnd", {});
      expect(waits()).toBe(0);
    })
  );

  it.effect("holds still elsewhere, and with less motion", () =>
    Effect.gen(function* () {
      const still = yield* bench(mark(false));
      const calm = yield* benchIn({ reduceMotion: true })(mark(true));

      expect([...moves(still), ...moves(calm)]).toHaveLength(0);
    })
  );
});
