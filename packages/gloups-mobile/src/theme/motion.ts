import {
  FadeInDown,
  ReduceMotion,
  type WithSpringConfig,
} from "react-native-reanimated";

/** A finger going down and coming back up. */
export const press: WithSpringConfig = {
  duration: 220,
  dampingRatio: 0.7,
  reduceMotion: ReduceMotion.System,
};
/** Whatever arrives: cards, sheets, result lines. */
export const settle: WithSpringConfig = {
  duration: 520,
  dampingRatio: 0.8,
  reduceMotion: ReduceMotion.System,
};
/** The ring, the macro bars and every figure. */
export const figure: WithSpringConfig = {
  duration: 900,
  dampingRatio: 0.9,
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
