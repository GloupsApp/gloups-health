import type { Surroundings } from "#ambient/components/Ambient";

/**
 * How much of the end of the screen something covers: the keyboard, or the
 * system's own bar without one. The app goes under Android's bar, which the
 * height of its keyboard does not count.
 */
export const coveredBelow = ({
  app: { insets, os },
  keyboard,
}: {
  readonly app: Pick<Surroundings, "insets" | "os">;
  /** How high the keyboard stands, 0 while it is hidden. */
  readonly keyboard: number;
}): number => {
  if (keyboard === 0) {
    return insets.bottom;
  }

  return os === "android" ? keyboard + insets.bottom : keyboard;
};

/**
 * The `offset` of a `KeyboardAvoidingView` in a page sheet. iOS starts the
 * sheet under the clock, and the kit measures from the top of the sheet: it
 * would leave the last points of the page behind the keyboard.
 */
export const keyboardOffset = ({
  insets,
  os,
}: Pick<Surroundings, "insets" | "os">): number =>
  os === "ios" ? insets.top : 0;
