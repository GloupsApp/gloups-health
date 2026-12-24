// How things move. The driver animates opacity and transforms only; rows that
// make room for others are moved by a layout transition.
import * as Animation from "@effect/ui-native/kit/Animation";
import * as LayoutAnimation from "@effect/ui-native/kit/LayoutAnimation";
import { motion } from "@gloups/ui/tokens";

import type { Surroundings } from "#ambient/components/Ambient";

type Motion = Pick<Surroundings, "reduceMotion">;

/** `press` for a finger, `settle` for what arrives, `figure` for a number. */
export type Spring = keyof typeof motion;

/** Of a spring of mass 1: how fast it swings, in radians per second. */
const swing = ({ duration }: { readonly duration: number }) =>
  (2 * Math.PI * 1000) / duration;

/** The spring `name`, or no movement for whoever asked for less of it. */
export const spring = (
  { reduceMotion }: Motion,
  name: Spring
): Animation.Transition => {
  const { damping } = motion[name];
  const speed = swing(motion[name]);

  return reduceMotion
    ? Animation.immediate
    : Animation.spring({ damping: 2 * damping * speed, stiffness: speed ** 2 });
};

/** Its duration is when a spring looks still. It stops half as long after. */
const REST = 1.5;

/** How long the spring `name` moves, in milliseconds. */
export const lasts = (name: Spring): number => motion[name].duration * REST;

/** Where the spring `name` is after `ms`, on its way from 0 to 1. */
export const springAt = (name: Spring, ms: number): number => {
  const { damping } = motion[name];
  const speed = swing(motion[name]);
  const seconds = ms / 1000;
  const ringing = Math.sqrt(1 - damping ** 2);
  const angle = speed * ringing * seconds;

  return ms >= lasts(name)
    ? 1
    : 1 -
        Math.exp(-damping * speed * seconds) *
          (Math.cos(angle) + (damping / ringing) * Math.sin(angle));
};

/** Between two things that arrive together, in milliseconds. */
const STAGGER = 40;

/**
 * Brings an element up into its place as it is first drawn, after the `index`
 * ones before it: `h.view.pipe(arrive(h.reads.app, 2))`. Glass draws nothing
 * under a view that fades in: move it with a transform instead.
 */
export const arrive = ({ reduceMotion }: Motion, index = 0) =>
  reduceMotion
    ? Animation.style({})
    : Animation.style(
        { opacity: 1, transform: [{ translateY: 0 }] },
        Animation.timing({
          delay: index * STAGGER,
          duration: lasts("settle"),
          easing: (at) => springAt("settle", at * lasts("settle")),
        }),
        { opacity: 0, transform: [{ translateY: 25 }] }
      );

/**
 * Without a `delete`: what leaves goes at once, and the others close the gap.
 * iOS applies it to all that the same commit removes, a screen that closes
 * included, whose views it would then remove twice, and the app would stop.
 */
export const ROWS: LayoutAnimation.Config = {
  create: { property: "opacity", type: "easeInEaseOut" },
  duration: motion.settle.duration,
  update: { springDamping: motion.settle.damping, type: "spring" },
};
const rows = LayoutAnimation.define("gloupsRows", ROWS);

/**
 * For the update that adds or removes rows, so the others close the gap:
 * `$.evolve({ rows }).viewTransition(makeRoom($.reads.app))`.
 */
export const makeRoom = ({ reduceMotion }: Motion): readonly string[] =>
  reduceMotion ? [] : [rows];

/** Moves what stands on the keyboard with it, on its own curve. */
export const withKeyboard = LayoutAnimation.define("gloupsKeyboard", {
  duration: 250,
  update: { type: "keyboard" },
});
