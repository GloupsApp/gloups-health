import { StyleSheet, View, type ViewProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Glass } from "@/components/Glass";
import { useTheme } from "@/theme/useTheme";

/**
 * The edge-to-edge bar holding a screen's closing actions, with a top hairline.
 * Lay it out after the scroll view, not over it: the content ends at its edge,
 * and its tint keeps whatever sits behind the glass from being read through.
 */
export function BottomBar({ style, children, ...props }: ViewProps) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Glass
      {...props}
      tint={`${theme.color.background}D9`}
      fallback={theme.color.background}
      style={[
        {
          paddingTop: theme.space.md,
          paddingHorizontal: theme.space.screen,
          paddingBottom: Math.max(insets.bottom, theme.space.md),
          gap: theme.space.sm,
        },
        style,
      ]}
    >
      <View
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: StyleSheet.hairlineWidth,
          backgroundColor: theme.color.line,
        }}
      />
      {children}
    </Glass>
  );
}
