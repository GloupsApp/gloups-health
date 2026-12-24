import { expect, layer } from "@effect/vitest";
import { ring as colors } from "@gloups/ui/tokens";
import * as Arr from "effect/Array";
import * as Effect from "effect/Effect";
import { Locator } from "effect/ui/testing";
import { afterEach, vi } from "vitest";

import type { RingProps } from "../../src/drawings/ring-arcs.ts";
import { Ring } from "../../src/drawings/Ring.ts";
import type { Look } from "../../src/kit/theme.ts";
import { benchIn, phone, type Said, say, withProp } from "../kit/bench.ts";
import { framesByHand } from "./phone-frames.ts";

/** The colour of what was eaten. */
const EATEN = "url(#day)";
const GREEN = "#30d158";
const LAP = colors.lap;
const TRACK = colors.line;

interface Fades {
  readonly opacity: {
    readonly transition: {
      readonly config: { readonly frames: readonly number[] };
    };
  };
}

const day: RingProps = {
  bonus: 0,
  cheer: 0,
  consumed: 0.5,
  halo: 0,
  lap: 0,
  moved: null,
  notches: [],
  past: 0,
  planned: 0,
  stale: false,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Draws the ring of the first day, then of each next one. */
const watch = (days: readonly RingProps[], reduceMotion = false) =>
  Effect.gen(function* () {
    const frames = framesByHand();
    const { play } = yield* benchIn({ reduceMotion })((h: Look<Said>, said) => [
      h.view.prop("testID", "next").on("press", () => say("next")),
      Ring(h, { props: days[said.length] ?? day }),
    ]);
    const drawn = (
      found: (props: Readonly<Record<string, unknown>>) => boolean
    ) =>
      Arr.filter(
        Arr.map(
          Locator.elements(play.root.container),
          ({ props }) => (props ?? {}) as Readonly<Record<string, unknown>>
        ),
        found
      );

    /** Where an arc of this colour starts on its circle, and the part of it that it covers. */
    const spanOf = (stroke: string, r?: number) => {
      const [found] = drawn(
        (props) =>
          props["stroke"] === stroke &&
          props["strokeDasharray"] !== undefined &&
          (r === undefined || props["r"] === r)
      );
      const [length = 0, around = 1] = (found?.["strokeDasharray"] ??
        []) as readonly number[];
      const offset = Number(found?.["strokeDashoffset"] ?? 0);

      return { length: length / around, start: -offset / around };
    };

    return {
      ...frames,
      arc: (stroke: string) => spanOf(stroke).length,
      drawn,
      spanOf,
      painted: (color: string) =>
        Arr.isArrayNonEmpty(
          drawn(
            ({ backgroundColor, stroke }) =>
              backgroundColor === color || stroke === color
          )
        ),
      next: play.fire(Locator.testId("next"), "press", { x: 0, y: 0 }),
      notches: () => drawn(({ width }) => width === 5),
      play,
      pulse: () => drawn(({ borderWidth }) => borderWidth === 18),
    };
  });

/** Where an arc is expected, as `spanOf` answers. */
const span = (start: number, length: number) => ({
  length: expect.closeTo(length, 9),
  start: expect.closeTo(start, 9),
});

/** The bolt of a day with movement. */
const boltOf = (props: Partial<RingProps>) =>
  Effect.map(watch([{ ...day, moved: 0.5, ...props }], true), ({ drawn }) =>
    drawn(({ width }) => width === 14)
  );

layer(phone, { buildPerTest: true })("the calorie ring", (it) => {
  it.effect("sweeps from nothing to the day, then asks for no frame", () =>
    Effect.gen(function* () {
      const { arc, frame, isAsked } = yield* watch([day]);

      expect(arc(EATEN)).toBe(0);
      yield* frame(1000);
      yield* frame(1300);
      expect(arc(EATEN)).toBeGreaterThan(0.1);
      expect(arc(EATEN)).toBeLessThan(0.5);
      expect(isAsked()).toBe(true);

      yield* frame(2500);
      expect(arc(EATEN)).toBeCloseTo(0.5, 9);
      expect(isAsked()).toBe(false);
    })
  );

  it.effect("goes on from what it shows when the day changes on the way", () =>
    Effect.gen(function* () {
      const { arc, frame, isAsked, next } = yield* watch([
        day,
        { ...day, consumed: 0.8 },
      ]);
      yield* frame(1000);
      yield* frame(1300);
      const before = arc(EATEN);

      yield* next;
      yield* frame(1316);
      expect(arc(EATEN)).toBe(before);
      yield* frame(1500);
      expect(arc(EATEN)).toBeGreaterThan(before);
      yield* frame(3000);
      expect(arc(EATEN)).toBeCloseTo(0.8, 9);
      expect(isAsked()).toBe(false);
    })
  );

  it.effect("puts each part of the day where it belongs on its circle", () =>
    Effect.gen(function* () {
      const { drawn, play, spanOf } = yield* watch(
        [{ ...day, bonus: 0.1, lap: 0.2, moved: 1, planned: 0.25 }],
        true
      );
      const spans = {
        bonus: spanOf(GREEN, 59),
        consumed: spanOf(EATEN, 59),
        lap: spanOf(LAP, 44),
        moved: spanOf(GREEN, 44),
        planned: spanOf("#ffc26673", 59),
      };

      expect(spans).toStrictEqual({
        // It closes the circle: the movement is what the day ends with.
        bonus: span(0.9, 0.1),
        consumed: span(0, 0.5),
        lap: span(0, 0.2),
        moved: span(0, 1),
        // It goes on from what was eaten.
        planned: span(0.5, 0.25),
      });
      // The grey track lies under the day, and not under the halo.
      expect(drawn(({ stroke }) => stroke === TRACK)).toMatchObject([
        { r: 59, strokeWidth: 14 },
      ]);
      // Every circle starts at the top, not at three o'clock.
      const group = play.root.get(Locator.tag("svgG"));
      expect(group.props?.["rotate"]).toStrictEqual([-90, 74, 74]);
      expect(play.root.all(Locator.tag("svgCircle"))).toHaveLength(
        group.children?.length ?? 0
      );
    })
  );

  it.effect("puts a notch where its meal ended, once the arc has passed", () =>
    Effect.gen(function* () {
      const quarter = { ...day, notches: [0.25, 0.5] };
      const moves = yield* watch([quarter]);
      const still = yield* watch([quarter], true);

      // On the middle of the arc: at three o'clock, then at six.
      expect(still.notches()).toMatchObject([
        { left: 133 - 2.5, top: expect.closeTo(74 - 2.5, 9) },
        { left: expect.closeTo(74 - 2.5, 9), top: 133 - 2.5 },
      ]);
      expect(moves.notches()).toHaveLength(2);
      for (const { animation } of moves.notches()) {
        const { config } = (animation as Fades).opacity.transition;
        // Fifty-four frames are nine tenths of a second.
        expect(Arr.takeWhile(config.frames, (at) => at === 0)).toHaveLength(55);
      }
    })
  );

  it.effect(
    "dims the bolt of a movement no longer known, but for a bonus",
    () =>
      Effect.gen(function* () {
        const fresh = yield* boltOf({});
        const stale = yield* boltOf({ stale: true });
        const earned = yield* boltOf({ bonus: 0.1, stale: true });

        // At the top of the movement ring.
        expect(fresh).toMatchObject([{ left: 67, opacity: 1, top: 23 }]);
        expect(stale).toMatchObject([{ opacity: 0.45 }]);
        expect(earned).toMatchObject([{ opacity: 1 }]);
      })
  );

  it.effect("keeps still when only a notch is added", () =>
    Effect.gen(function* () {
      const { frame, isAsked, next, notches } = yield* watch([
        day,
        { ...day, notches: [0.2, 0.4] },
      ]);
      yield* frame(1000);
      yield* frame(2500);

      yield* next;
      expect(notches()).toHaveLength(2);
      expect(isAsked()).toBe(false);
    })
  );

  // Native leaves on a circle the dashes it had: a track must not become one
  // of the arcs, nor an arc the track.
  it.effect("keeps each circle to one part as others come and go", () =>
    Effect.gen(function* () {
      const { next, play } = yield* watch(
        [
          { ...day, bonus: 0.1, lap: 0.2, moved: 1, planned: 0.2 },
          { ...day, consumed: 0, halo: 0.4, moved: 0.6, past: 0.1 },
        ],
        true
      );
      const track = withProp("stroke")("#30d1582e");
      const before = play.root.get(track);
      yield* next;

      expect(play.root.get(track)).toBe(before);
    })
  );

  it.effect("lands at once for whoever asked for less motion", () =>
    Effect.gen(function* () {
      const { arc, isAsked, next, pulse } = yield* watch(
        [
          { ...day, moved: 0.5 },
          { ...day, cheer: 1, consumed: 0.8, moved: 1 },
        ],
        true
      );
      expect(arc(EATEN)).toBeCloseTo(0.5, 9);
      expect(isAsked()).toBe(false);

      yield* next;
      expect(arc(EATEN)).toBeCloseTo(0.8, 9);
      expect(isAsked()).toBe(false);
      expect(pulse()).toMatchObject([{ animation: { opacity: { value: 0 } } }]);
    })
  );

  it.effect("draws nothing green on a day no watch followed", () =>
    Effect.gen(function* () {
      const { painted } = yield* watch([day], true);
      const followed = yield* watch([{ ...day, moved: 0 }], true);

      expect(painted("#30d158")).toBe(false);
      expect(followed.painted("#30d158")).toBe(true);
    })
  );

  it.effect("draws no halo on a day at its budget", () =>
    Effect.gen(function* () {
      const at = yield* watch([{ ...day, consumed: 1 }], true);
      const over = yield* watch([{ ...day, consumed: 1, halo: 0.3 }], true);
      const past = yield* watch(
        [{ ...day, consumed: 1, halo: 1, past: 0.2 }],
        true
      );

      expect(at.arc("#ffc26699")).toBe(0);
      expect(over.arc("#ffc26699")).toBeCloseTo(0.3, 9);
      expect(past.arc("#ff7a6b66")).toBeCloseTo(1, 9);
      expect(past.arc("#ff7a6b")).toBeCloseTo(0.2, 9);
    })
  );
});

layer(phone, { buildPerTest: true })("the pulse of movement", (it) => {
  const moved = { ...day, moved: 1 };

  const ring = withProp("borderWidth")(18);

  /** Where the pulse goes, each time native says that it has arrived. */
  const beats = (days: readonly RingProps[]) =>
    Effect.gen(function* () {
      const { next, play, pulse } = yield* watch(days);
      const target = Effect.sync(() => {
        const animation = pulse()[0]?.["animation"] as
          | { readonly opacity: { readonly value: number } }
          | undefined;

        return animation?.opacity.value;
      });
      yield* next;

      return yield* Effect.forEach(
        Arr.range(1, 6),
        () => Effect.tap(target, () => play.fire(ring, "animationEnd", {})),
        { concurrency: 1 }
      );
    });

  it.effect("goes up and down twice on a rise, and never on a fall", () =>
    Effect.gen(function* () {
      const rise = yield* beats([moved, { ...moved, cheer: 1 }]);
      const fall = yield* beats([{ ...moved, cheer: 1 }, moved]);

      expect(rise).toStrictEqual([0.4, 0, 0.4, 0, 0, 0]);
      expect(fall).toStrictEqual([0, 0, 0, 0, 0, 0]);
    })
  );
});
