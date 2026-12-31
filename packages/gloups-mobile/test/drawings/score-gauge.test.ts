import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";

import { ScoreGauge } from "../../src/drawings/ScoreGauge.ts";
import { bench, phone } from "../kit/bench.ts";

const gauge = (value: number | null) =>
  Effect.map(
    bench((h) =>
      ScoreGauge(h, {
        props: { color: "#c4000f", size: 27, stroke: 7, value },
      })
    ),
    ({ play }) => play.root.all(Locator.tag("svgCircle"))
  );

layer(phone, { buildPerTest: true })("the score gauge", (it) => {
  it.effect("is as long as the mark, and an empty track without one", () =>
    Effect.gen(function* () {
      const [, half] = yield* gauge(50);
      const none = yield* gauge(0);
      const unknown = yield* gauge(null);

      expect(half).toMatchObject({
        props: {
          // From the top, not from three o'clock.
          rotate: [-90, 13.5, 13.5],
          stroke: "#c4000f",
          strokeDasharray: [
            expect.closeTo(10 * Math.PI, 9),
            expect.closeTo(20 * Math.PI, 9),
          ],
        },
      });
      expect(none).toHaveLength(1);
      expect(unknown).toHaveLength(1);
    })
  );

  // Android would go on showing the mark of the product before.
  it.effect("changes what a group holds, never what the drawing does", () =>
    Effect.gen(function* () {
      const { play } = yield* bench((h) =>
        ScoreGauge(h, {
          props: { color: "#c4000f", size: 27, stroke: 7, value: 50 },
        })
      );

      expect(play.root.get(Locator.tag("svg"))).toMatchObject({
        children: [{ tag: "svgG" }],
      });
    })
  );
});
