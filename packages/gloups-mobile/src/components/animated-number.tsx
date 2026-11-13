import { useEffect, useState } from "react";
import { Text } from "react-native";
import type { StyleProp, TextStyle } from "react-native";
import {
  useAnimatedReaction,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { figure } from "@/theme/motion";

/**
 * A figure that runs to its new value. It stays a real Text, the only kind that sits on the
 * baseline of the words beside it, so this text alone redraws, and only while it moves.
 */
export const AnimatedNumber = ({
  value,
  format,
  style,
  maxFontSizeMultiplier,
}: {
  value: number;
  format: (value: number) => string;
  style?: StyleProp<TextStyle>;
  /** For a figure inside a frame that cannot grow with the text. */
  maxFontSizeMultiplier?: number;
}) => {
  const shown = useSharedValue(value);
  const [displayed, setDisplayed] = useState(value);

  useEffect(() => {
    // A spring comes to rest within a threshold of its target, which can round one short.
    shown.value = withSpring(value, figure, (finished) => {
      if (finished) {
        shown.value = value;
      }
    });
  }, [shown, value]);

  useAnimatedReaction(
    () => Math.round(shown.value),
    (current, previous) => {
      if (current !== previous) {
        scheduleOnRN(setDisplayed, current);
      }
    }
  );

  return (
    <Text
      style={style}
      maxFontSizeMultiplier={maxFontSizeMultiplier}
      accessibilityLabel={format(value)}
    >
      {format(displayed)}
    </Text>
  );
};
