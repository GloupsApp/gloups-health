import * as Haptics from "expo-haptics";
import { Pressable } from "react-native";
import type { PressableProps, StyleProp, ViewStyle } from "react-native";
import {
  createAnimatedComponent,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";

import { press, settle } from "@/theme/motion";

const AnimatedPressable = createAnimatedComponent(Pressable);
const DISABLED = { opacity: 0.4 };

/**
 * A Pressable that gives under the finger. The scale never goes through React.
 * Disabled, it fades like every other disabled control; `dim={false}` keeps the
 * look of a tap that is only inert here, or that shows its own busy state.
 */
export const Tap = ({
  haptic = false,
  dim = true,
  onPress,
  onPressIn,
  onPressOut,
  style,
  ...props
}: Omit<PressableProps, "style"> & {
  style?: StyleProp<ViewStyle>;
  haptic?: boolean;
  dim?: boolean;
}) => {
  const scale = useSharedValue(1);

  const pressed = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }],
  }));

  return (
    <AnimatedPressable
      // Every Tap acts, so VoiceOver says so unless the caller names another role.
      accessibilityRole="button"
      {...props}
      onPressIn={(event) => {
        scale.set(withSpring(0.97, press));
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        scale.set(withSpring(1, settle));
        onPressOut?.(event);
      }}
      onPress={(event) => {
        if (haptic) {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
            () => null
          );
        }

        onPress?.(event);
      }}
      style={[style, pressed, dim && props.disabled === true && DISABLED]}
    />
  );
};
