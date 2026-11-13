import { GlassView, isGlassEffectAPIAvailable } from "expo-glass-effect";
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  View,
  type ViewProps,
} from "react-native";
import { create } from "zustand";

import { useTheme } from "@/theme/useTheme";

const GLASS = Platform.OS === "ios" && isGlassEffectAPIAvailable();

const useReduceTransparency = create(() => false);
if (GLASS) {
  void AccessibilityInfo.isReduceTransparencyEnabled()
    .then((reduced) => useReduceTransparency.setState(reduced, true))
    .catch(() => undefined);
  AccessibilityInfo.addEventListener("reduceTransparencyChanged", (reduced) =>
    useReduceTransparency.setState(reduced, true)
  );
}

/**
 * Liquid Glass for navigation and floating controls only, never for content.
 * Below iOS 26, or with Reduce Transparency on, it is an opaque `fallback` fill
 * (the card colour with a hairline by default) so the text on it never depends on what scrolls behind.
 * The glass does not render under an ancestor that mounts at opacity 0: animate
 * its arrival with a transform, not a fade.
 */
export function Glass({
  tint,
  fallback,
  dark = false,
  interactive = false,
  style,
  ...props
}: ViewProps & {
  /** Tints the glass; also the opaque fill when glass is off, unless `fallback` says otherwise. */
  tint?: string;
  fallback?: string;
  /** Over a camera or a photo: dark glass, or a dark translucent fill, for white content. */
  dark?: boolean;
  interactive?: boolean;
}) {
  const theme = useTheme();
  const reduced = useReduceTransparency();

  if (!GLASS || reduced) {
    const fill = fallback ?? tint ?? (dark ? theme.overlay.glass : undefined);
    return (
      <View
        {...props}
        style={[
          fill === undefined
            ? {
                backgroundColor: theme.color.card,
                borderWidth: StyleSheet.hairlineWidth,
                borderColor: theme.color.line,
              }
            : { backgroundColor: fill },
          style,
        ]}
      />
    );
  }
  return (
    <GlassView
      {...props}
      glassEffectStyle="regular"
      colorScheme={dark ? "dark" : "auto"}
      tintColor={tint}
      isInteractive={interactive}
      style={style}
    />
  );
}
