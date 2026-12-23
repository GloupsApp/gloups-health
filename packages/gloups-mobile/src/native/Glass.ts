// Liquid Glass, through Expo's view. The kit's own `Glass` has no interactive
// glass, and no dark one over a photo.
import type * as Native from "@effect/ui-native/Native";

import { expoView } from "./Expo.ts";
import { installed, nativeView } from "./view.ts";

/**
 * Whether this phone draws Liquid Glass: iOS 26 and later. The tab bar's
 * accessory comes with it.
 */
export const hasLiquidGlass = (): boolean =>
  installed<{ readonly isGlassEffectAPIAvailable: boolean }>("ExpoGlassEffect")
    ?.isGlassEffectAPIAvailable === true;

export interface GlassProps {
  readonly tintColor?: Native.Color | undefined;
  /** Answers a touch with the system's shimmer. */
  readonly isInteractive?: boolean | undefined;
  readonly colorScheme?: "auto" | "light" | "dark" | undefined;
}

const glass = expoView<GlassProps>("ExpoGlassEffect_GlassView");
const plain = nativeView<object, GlassProps>()("noGlass", {
  viewName: "RCTView",
});

/**
 * A glass surface, shaped by its `borderRadius`. Where the phone has no glass
 * it is a plain view, so give it a colour there. It draws nothing under a view
 * that arrives from opacity 0: move that view instead.
 */
export const Glass = <Msg>(
  h: Native.H<Msg>
): Native.ViewElement<
  Msg,
  never,
  Native.ViewEvents,
  string,
  Native.ViewProps & GlassProps
> =>
  hasLiquidGlass() ? glass(h).prop("glassEffectStyle", "regular") : plain(h);
