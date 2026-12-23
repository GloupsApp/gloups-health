import * as Native from "#native/Glass";

import { type Look, theme } from "./theme.ts";

export interface GlassOptions {
  /** Tints the glass, and fills the surface where there is none. */
  readonly tint?: string | undefined;
  /** Fills the surface where there is no glass, in place of `tint`. */
  readonly fallback?: string | undefined;
  /** Over a camera or a photo, for white content. */
  readonly dark?: boolean | undefined;
  /** Answers a touch with the system's shimmer. */
  readonly interactive?: boolean | undefined;
}

/**
 * Liquid Glass, for navigation and floating controls and never for content.
 * Before iOS 26, on Android and with Reduce Transparency on, it is opaque: the
 * card's colour and a hairline, unless `tint` or `fallback` say otherwise. So
 * what is written on it never depends on what scrolls behind.
 */
export const Glass = <Msg>(
  h: Look<Msg>,
  { dark = false, fallback, interactive = false, tint }: GlassOptions = {}
) => {
  const { hairline, reduceTransparency, scheme } = h.reads.app;
  const { color, overlay } = theme(scheme);

  const glass = Native.Glass(h);

  if (Native.hasLiquidGlass() && !reduceTransparency) {
    return glass.props({
      colorScheme: dark ? "dark" : "auto",
      isInteractive: interactive,
      tintColor: tint,
    });
  }

  // Glass or not, the caller draws on it the same way.
  const plain = h.view as typeof glass;
  const fill = fallback ?? tint ?? (dark ? overlay.glass : undefined);

  return plain.style(
    fill === undefined
      ? {
          backgroundColor: color.card,
          borderColor: color.line,
          borderWidth: hairline,
        }
      : { backgroundColor: fill }
  );
};
