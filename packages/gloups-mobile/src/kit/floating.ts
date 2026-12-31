import type { Surroundings } from "#ambient/components/Ambient";
import { hasLiquidGlass } from "#native/Glass";

/** The control that floats over a tab bar that cannot carry it. */
export const FLOATING_HEIGHT = 52;

const GAP = 10;

/** Between the home indicator and what floats: a tab bar, and a gap. */
export const floatingBottom = ({
  insets,
  os,
}: Pick<Surroundings, "insets" | "os">): number =>
  insets.bottom + (os === "android" ? 80 : 49) + GAP;

/** What it hides of the end of a page: nothing where the tab bar carries it. */
export const floatingCover = (): number =>
  hasLiquidGlass() ? 0 : FLOATING_HEIGHT + GAP;
