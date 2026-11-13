import { FadeInDown, ReduceMotion } from "react-native-reanimated";
import type { WithSpringConfig } from "react-native-reanimated";

/** A finger going down and coming back up. */
export const press: WithSpringConfig = {
  dampingRatio: 0.7,
  duration: 220,
  reduceMotion: ReduceMotion.System,
};

/** Whatever arrives: cards, sheets, result lines. */
export const settle: WithSpringConfig = {
  dampingRatio: 0.8,
  duration: 520,
  reduceMotion: ReduceMotion.System,
};

/** The ring, the macro bars and every figure. */
export const figure: WithSpringConfig = {
  dampingRatio: 0.9,
  duration: 900,
  reduceMotion: ReduceMotion.System,
};

/** Between two things that arrive together. */
export const STAGGER_MS = 40;

export function arrive(delay = 0) {
  return FadeInDown.delay(delay)
    .springify()
    .duration(520)
    .dampingRatio(0.8)
    .reduceMotion(ReduceMotion.System);
}
