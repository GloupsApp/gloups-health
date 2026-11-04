import { useEffect } from 'react';
import { View } from 'react-native';
import { useIsFocused } from 'expo-router';
import Animated, {
  Easing,
  ReduceMotion,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';

const SPARKLE = 'M12 6 13.6 10.5 18 12 13.6 13.5 12 18 10.4 13.5 6 12 10.4 10.5z';

/**
 * The coach's mark, twinkling now and then with a smaller one catching the
 * light beside it. `rest` sets the pause between two twinkles: long on a
 * button, short while the coach is thinking. Still under reduced motion, and
 * on a screen out of sight.
 */
export function Sparkle({ size, color, rest }: { size: number; color: string; rest: number }) {
  const twinkle = useSharedValue(0);
  // Every tab keeps its screen mounted, so a hidden one would animate forever.
  const focused = useIsFocused();

  useEffect(() => {
    if (!focused) return;
    twinkle.value = withRepeat(
      withSequence(
        withDelay(rest, withTiming(1, { duration: 520, easing: Easing.out(Easing.back(2.2)) })),
        withTiming(0, { duration: 700, easing: Easing.inOut(Easing.ease) }),
      ),
      -1,
      false,
      undefined,
      ReduceMotion.System,
    );
    return () => {
      cancelAnimation(twinkle);
      twinkle.value = 0;
    };
  }, [twinkle, rest, focused]);

  const star = useAnimatedStyle(() => ({
    transform: [{ rotate: `${twinkle.value * 45}deg` }, { scale: 1 + twinkle.value * 0.14 }],
  }));
  const glint = useAnimatedStyle(() => ({
    opacity: twinkle.value,
    transform: [{ scale: 0.3 + twinkle.value * 0.7 }],
  }));
  const glintSize = Math.round(size * 0.42);

  return (
    <View style={{ width: size, height: size }} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Animated.View style={star}>
        <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round">
          <Path d={SPARKLE} />
        </Svg>
      </Animated.View>
      <View pointerEvents="none" style={{ position: 'absolute', top: -size * 0.125, right: -size * 0.125 }}>
        <Animated.View style={glint}>
          <Svg width={glintSize} height={glintSize} viewBox="0 0 24 24" fill={color}>
            <Path d={SPARKLE} />
          </Svg>
        </Animated.View>
      </View>
    </View>
  );
}
