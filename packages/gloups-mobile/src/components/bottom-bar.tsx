import { StyleSheet, View } from "react-native";
import type { ViewProps } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Glass } from "@/components/glass";
import { useTheme } from "@/theme/use-theme";

/**
 * The edge-to-edge bar holding a screen's closing actions, with a top hairline.
 * Lay it out after the scroll view, not over it: the content ends at its edge,
 * and its tint keeps whatever sits behind the glass from being read through.
 */
export const BottomBar = ({ style, children, ...props }: ViewProps) => {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  return (
    <Glass
      {...props}
      tint={`${theme.color.background}D9`}
      fallback={theme.color.background}
      style={[
        {
          gap: theme.space.sm,
          paddingBottom: Math.max(insets.bottom, theme.space.md),
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.md,
        },
        style,
      ]}
    >
      <View
        style={{
          backgroundColor: theme.color.line,
          height: StyleSheet.hairlineWidth,
          left: 0,
          position: "absolute",
          right: 0,
          top: 0,
        }}
      />
      {children}
    </Glass>
  );
};
