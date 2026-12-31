// What the calorie ring draws, in numbers.
import * as Num from "effect/Number";
import * as Record from "effect/Record";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

import { lasts, springAt } from "#kit/motion";

/** A part of a circle, from its top and clockwise. */
const Turn = Schema.Finite.check(Schema.isBetween({ maximum: 1, minimum: 0 }));

export const RingProps = Schema.Struct({
  /** What was eaten of the day's budget. */
  consumed: Turn,
  /** What is planned of it, after what was eaten. */
  planned: Turn,
  /** What movement added to it: the end of the circle. */
  bonus: Turn,
  /** Past the budget, how much of the way to the day's spending. */
  halo: Turn,
  /** Past the day's spending, how far. */
  past: Turn,
  /** The movement ring, towards a usual day. `null` draws none. */
  moved: Schema.NullOr(Turn),
  /** Its second lap, past a usual day. */
  lap: Turn,
  /** Whether what is known of movement is old. */
  stale: Schema.Boolean,
  /** Where each meal ended, but the last one: the arc itself ends there. */
  notches: Schema.Array(Turn),
  /** A rise plays the pulse of the movement ring once. */
  cheer: Schema.Finite,
});
export type RingProps = typeof RingProps.Type;

/** How long each arc is, as a part of its circle. */
export const Arcs = Schema.Struct({
  bonus: Schema.Finite,
  consumed: Schema.Finite,
  halo: Schema.Finite,
  lap: Schema.Finite,
  moved: Schema.Finite,
  past: Schema.Finite,
  planned: Schema.Finite,
});
export type Arcs = typeof Arcs.Type;

export const NONE: Arcs = {
  bonus: 0,
  consumed: 0,
  halo: 0,
  lap: 0,
  moved: 0,
  past: 0,
  planned: 0,
};

export const arcsOf = (props: RingProps): Arcs => ({
  ...Struct.pick(props, Struct.keys(NONE)),
  moved: props.moved ?? 0,
});

/** When each arc leaves, in milliseconds: the day first, then the rest. */
const LEAVES: Arcs = {
  bonus: 40,
  consumed: 0,
  halo: 40,
  lap: 80,
  moved: 40,
  past: 80,
  planned: 80,
};

/**
 * The arcs `ms` after they left `from` for `to`, where they end exactly. One
 * with nowhere to go is gone at once: its round ends would linger as a dot.
 */
export const arcsAt = (from: Arcs, to: Arcs, ms: number): Arcs =>
  Record.map(to, (end, name) => {
    const since = ms - LEAVES[name];
    const start = from[name];

    if (end === 0 || since >= lasts("figure")) {
      return end;
    }

    return since <= 0
      ? start
      : Num.clamp(start + (end - start) * springAt("figure", since), {
          maximum: 1,
          minimum: 0,
        });
  });

/** The side of the drawing, in points: the halo is its widest circle. */
export const SIZE = 148;
export const CENTRE = SIZE / 2;

/** The circles, from the outside in. */
export const HALO = { r: 71, strokeWidth: 4 };
export const DAY = { r: 59, strokeWidth: 14 };
export const MOVEMENT = { r: 44, strokeWidth: 10 };

/** Draws of a circle the part from `start` on, never past where it closes. */
export const dash = (r: number, start: number, length: number) => {
  const around = 2 * Math.PI * r;

  return {
    strokeDasharray: [Math.min(length, 1 - start) * around, around],
    strokeDashoffset: -start * around,
  };
};

/** The point of the day's circle at this part of the turn. */
export const pointAt = (turn: number) => {
  const angle = (turn - 0.25) * 2 * Math.PI;

  return {
    x: CENTRE + DAY.r * Math.cos(angle),
    y: CENTRE + DAY.r * Math.sin(angle),
  };
};
