import type { ReactNode } from "react";
import { Text } from "react-native";
import type { StyleProp, TextStyle } from "react-native";

import { useTheme } from "@/theme/use-theme";

/** An iOS section header: small grey capitals above a group, read by VoiceOver as a heading. */
export const Eyebrow = ({
  children,
  color,
  style,
}: {
  children: ReactNode;
  color?: string;
  style?: StyleProp<TextStyle>;
}) => {
  const theme = useTheme();

  return (
    <Text
      accessibilityRole="header"
      style={[
        theme.text.eyebrow,
        { color: color ?? theme.color.inkSecondary },
        style,
      ]}
    >
      {children}
    </Text>
  );
};
