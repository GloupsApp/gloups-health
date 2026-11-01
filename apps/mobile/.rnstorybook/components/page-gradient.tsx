import { gloupsPageGradientColors } from "@gloups/ui";
import type { GloupsColorScheme } from "@gloups/ui";
import { LinearGradient } from "expo-linear-gradient";
import type { StyleProp, ViewStyle } from "react-native";

interface PageGradientProps {
  colorScheme: GloupsColorScheme;
  style?: StyleProp<ViewStyle>;
}

export const PageGradient = ({ colorScheme, style }: PageGradientProps) => (
  <LinearGradient
    accessible={false}
    colors={gloupsPageGradientColors[colorScheme]}
    end={{ x: 0.5, y: 1 }}
    pointerEvents="none"
    start={{ x: 0.5, y: 0 }}
    style={style}
  />
);
