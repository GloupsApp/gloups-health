import { expect, layer } from "@effect/vitest";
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

    return {
      ...frames,
      /** The part of its circle an arc of this colour is drawn on. */
      arc: (stroke: string) => {
        const [found] = drawn(
          (props) =>
            props["stroke"] === stroke && props["strokeDasharray"] !== undefined
        );
        const [length = 0, around = 1] = (found?.["strokeDasharray"] ??
          []) as readonly number[];

        return length / around;
      },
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
