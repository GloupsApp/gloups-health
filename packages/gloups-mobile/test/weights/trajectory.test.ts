import type { Gesture } from "@effect/ui-native/kit/Pan";
import { TestDevice } from "@effect/ui-native/testing";
import { expect, layer } from "@effect/vitest";
import type { Progress } from "@gloups/domain/rules/progress";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as KeyValueStore from "effect/persistence/KeyValueStore";
import * as Component from "effect/ui/Component";
import { Locator } from "effect/ui/testing";

import * as Storage from "../../src/native/services/Storage.ts";
import { scrubHint } from "../../src/weights/commands.ts";
import { Trajectory } from "../../src/weights/components/Trajectory.ts";
import { bench, phone, withProp } from "../kit/bench.ts";
import { answers } from "../sync/journal.ts";
import { now, plain, readings, reportOf } from "./reports.ts";

const WIDTH = 326;
/** Where the plot starts on the screen. */
const LEFT = 32;

const plot = withProp("role")("slider");
const hint = Locator.text(/^Slide your finger along the curve/u);
const Hinted = Trajectory.pipe(Component.provide(scrubHint));

const gesture = (x: number): Gesture => ({
  dx: 0,
  dy: 0,
  moveX: x,
  moveY: 0,
  numberActiveTouches: 1,
  vx: 0,
  vy: 0,
  x0: x,
  y0: 0,
});

/** The curve, laid out on a phone. */
const curve = (report: Progress) =>
  Effect.gen(function* () {
    const device = yield* TestDevice.TestDevice;
    device.setMeasure(() => ({ height: 200, width: WIDTH, x: LEFT, y: 300 }));
    const drawn = yield* bench((h) => Hinted(h, { props: { now, report } }));
    const { play } = drawn;
    yield* play.fire(plot, "layout", {
      layout: { height: 200, width: WIDTH, x: 0, y: 0 },
    });

    return {
      ...drawn,
      step: (actionName: "increment" | "decrement") =>
        play.fire(plot, "accessibilityAction", { actionName }),
      told: () => plain(play.root.text()),
      touch: (event: "panStart" | "pan" | "panEnd" | "panCancel", x = 0) =>
        play.fire(plot, event, gesture(LEFT + x)),
      value: () => {
        const { text } = drawn.props(plot)["accessibilityValue"] as {
          readonly text?: string;
        };

        return text === undefined ? null : plain(text);
      },
    };
  });

const month = reportOf({ days: 28 });
/** It goes up, so nobody knows when the target comes. */
const upwards = reportOf({
  days: 28,
  weighIns: readings({ days: 28, perWeek: 0.5 }),
});
const scrubbed = KeyValueStore.KeyValueStore.use((store) =>
  store.get("gloups.progress.scrubbed")
);

layer(Layer.merge(phone, Storage.layerMemory), { buildPerTest: true })(
  "the weight curve in full",
  (it) => {
    it.effect("reads the last weigh-in at rest, and each one touched", () =>
      Effect.gen(function* () {
        const { told, touch, value } = yield* curve(upwards);
        const rest = told();
        yield* touch("panStart", 0);
        const first = told();
        yield* touch("pan", WIDTH / 2);
        const middle = value();
        yield* touch("panEnd");

        expect(rest).toContain("Dec 21 · weigh-in 76.9 kg · average 76.7 kg");
        expect(first).toContain("Nov 24 · weigh-in 75.0 kg · average 75.0 kg");
        expect(middle).toMatch(/^December 7, weigh-in 75.9 kilos/u);
        expect(value()).toBeNull();
        expect(told()).toContain("Dec 21 · weigh-in 76.9 kg");
      })
    );

    it.effect("reads the road ahead past the last weigh-in", () =>
      Effect.gen(function* () {
        const { told, touch, value } = yield* curve(month);
        yield* touch("panStart", WIDTH);
        expect(told()).toMatch(/· projected 7\d\.\d kg/u);
        expect(value()).toMatch(/, projected 7\d\.\d kilos$/u);
        yield* touch("panCancel");
        expect(value()).toBeNull();
      })
    );

    it.effect("is heard, and read a step at a time", () =>
      Effect.gen(function* () {
        const { props, step, value } = yield* curve(month);
        expect(plain(String(props(plot)["accessibilityLabel"]))).toBe(
          "Weight curve, since the start. Average weight 73.3 kilos, \u22121.7 kilos since November 24."
        );
        expect(props(plot)).toMatchObject({
          accessibilityActions: [{ name: "increment" }, { name: "decrement" }],
          accessible: true,
        });

        yield* step("decrement");
        const before = value();
        yield* step("increment");
        const last = value();
        yield* step("increment");

        expect(before).toMatch(/^December 20, weigh-in/u);
        expect(last).toMatch(/^December 21, weigh-in/u);
        expect(value()).toMatch(/^December 28, projected/u);
      })
    );

    it.effect("shows the period that is picked, and drops what was read", () =>
      Effect.gen(function* () {
        const { play, press, step, told, value } = yield* curve(month);
        yield* step("decrement");
        yield* press("Curve over two weeks");

        expect(value()).toBeNull();
        expect(told()).toContain("Dec 7");
        expect(told()).not.toContain("Nov 24");
        yield* play
          .expect(withProp("accessibilityLabel")("Curve since the start"))
          .toExist();
      })
    );

    it.effect("offers no period to a road shorter than all of them", () =>
      Effect.gen(function* () {
        const { play } = yield* curve(reportOf({ days: 10 }));
        yield* play.expect(withProp("role")("tablist")).toBeAbsent();
      })
    );

    it.effect("tells how to read it until a finger has", () =>
      Effect.gen(function* () {
        const { play, touch } = yield* curve(month);
        yield* play.expect(hint).toExist();
        yield* scrubbed.pipe(answers(undefined));
        yield* touch("panStart", 10);
        yield* play.expect(hint).toBeAbsent();
        yield* scrubbed.pipe(answers("1"));

        const again = yield* curve(month);
        yield* again.play.expect(hint).toBeAbsent();
      })
    );
  }
);
