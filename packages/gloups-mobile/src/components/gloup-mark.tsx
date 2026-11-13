import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { useTheme } from "@/theme/use-theme";

const GLOUP =
  "M86 23C108 12 123 36 143 50C171 68 192 73 219 70C247 66 263 62 281 65C301 69 317 81 322 102C334 151 311 200 272 233C232 269 173 290 121 287C68 285 29 263 15 227C3 197 4 156 17 119C29 78 55 38 86 23ZM114 119C149 112 202 96 243 104C265 108 277 115 277 132C275 155 254 170 227 177C199 186 164 185 141 177C122 171 110 171 105 177C98 188 109 199 123 211C132 220 133 229 124 229C102 229 82 220 64 205C41 185 43 159 58 145C71 132 93 123 114 119Z";

// The hop: squash, leap, land, settle.
const T = [0, 0.15, 0.4, 0.62, 0.75, 1];

/**
 * The Gloup, the coach's face. With `enter` it hops once as it appears, never
 * again; everywhere else it holds still.
 */
export const GloupMark = ({
  size,
  enter = false,
}: {
  size: number;
  enter?: boolean;
}) => {
  const theme = useTheme();
  const k = size / 46;
  const hop = useSharedValue(0);

  useEffect(() => {
    if (enter) {
      hop.value = withDelay(
        250,
        withTiming(1, {
          duration: 1100,
          easing: Easing.linear,
          reduceMotion: ReduceMotion.System,
        }),
        ReduceMotion.System
      );
    }
  }, [enter, hop]);

  const body = useAnimatedStyle(() => ({
    transform: [
      { translateY: interpolate(hop.value, T, [0, 0, -6, 0, 0, 0]) * k },
      { scaleX: interpolate(hop.value, T, [1, 1.1, 0.94, 1.08, 0.98, 1]) },
      { scaleY: interpolate(hop.value, T, [1, 0.88, 1.08, 0.92, 1.02, 1]) },
    ],
  }));

  return (
    <View
      pointerEvents="none"
      accessible={false}
      style={{ height: size, width: size }}
    >
      {/* Squash and stretch pivot on the floor the Gloup stands on. */}
      <Animated.View style={[{ transformOrigin: "bottom" }, body]}>
        <Svg width={size} height={size} viewBox="0 0 336 310">
          <Path d={GLOUP} fill={theme.color.ink} fillRule="evenodd" />
        </Svg>
      </Animated.View>
    </View>
  );
};
