import { LinearGradient } from "expo-linear-gradient";
import { memo, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";

import { useTheme } from "@/theme/use-theme";

const LINES = [
  "fridge",
  "ideas",
  "onions",
  "sauce",
  "cheese",
  "calories",
  "lemon",
  "plate",
] as const;

const LINE_MS = 2600;

/** Between two steps, the bar creeps this far toward the next one, never all the way. */
const CREEP = 0.85;

/** One wisp of steam: rises, sways and fades, over and over. */
function Steam({ x, delay }: { x: number; delay: number }) {
  const theme = useTheme();
  const rise = useSharedValue(0);

  useEffect(() => {
    rise.value = withDelay(
      delay,
      withRepeat(
        withTiming(1, {
          duration: 1800,
          easing: Easing.out(Easing.quad),
          reduceMotion: ReduceMotion.System,
        }),
        -1,
        false,
        undefined,
        ReduceMotion.System
      )
    );
  }, [delay, rise]);

  const style = useAnimatedStyle(() => ({
    opacity: rise.value < 0.2 ? rise.value * 4 : 0.8 * (1 - rise.value),
    transform: [
      { translateY: -34 * rise.value },
      { translateX: 4 * Math.sin(rise.value * 6) },
    ],
  }));

  return (
    <Animated.View style={[{ left: x, position: "absolute", top: 22 }, style]}>
      <Svg width={12} height={22} viewBox="0 0 12 22" fill="none">
        <Path
          d="M6 21c-4-4 4-7 0-11s4-6 0-9"
          stroke={theme.color.inkTertiary}
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      </Svg>
    </Animated.View>
  );
}

/**
 * A bar that says how far along it is. Between two real steps it creeps
 * toward the next one on its own, so a long wait never looks stuck; it never
 * reaches a step the answer has not.
 */
export function Progress({
  done,
  total,
  stepMs,
}: {
  done: number;
  total: number;
  stepMs: number;
}) {
  const theme = useTheme();
  const width = useSharedValue(0);

  useEffect(() => {
    const reached = Math.min(1, done / total);
    const next = Math.min(1, (done + CREEP) / total);
    width.value = withSequence(
      withTiming(Math.max(reached, width.value), {
        duration: 400,
        reduceMotion: ReduceMotion.System,
      }),
      withTiming(next, {
        duration: stepMs,
        easing: Easing.out(Easing.cubic),
        reduceMotion: ReduceMotion.System,
      })
    );
  }, [done, total, stepMs, width]);

  const style = useAnimatedStyle(() => ({ width: `${width.value * 100}%` }));

  return (
    <View
      style={{
        backgroundColor: theme.color.track,
        borderRadius: 2,
        height: 4,
        overflow: "hidden",
      }}
    >
      <Animated.View
        style={[
          { backgroundColor: theme.color.accent, borderRadius: 2, height: 4 },
          style,
        ]}
      />
    </View>
  );
}

/**
 * The wait for the model in one card above the rows still cooking: a line
 * that changes every few seconds, and a bar that fills as the answer comes in.
 */
export function CookingLoader({
  done,
  total,
  stepMs,
  caption,
  lines: given,
}: {
  /** Steps already written, out of total. */
  done: number;
  total: number;
  /** How long a step usually takes, for the bar to creep at the right pace. */
  stepMs: number;
  /** Said after the line: "3 repas sur 10". */
  caption?: string;
  lines?: string[];
}) {
  const theme = useTheme();
  const { t } = useTranslation();

  const lines =
    given ?? LINES.map((key) => t(`planning.cookingLoader.lines.${key}`));

  const [line, setLine] = useState(0);

  useEffect(() => {
    const timer = setInterval(
      () => setLine((current) => (current + 1) % lines.length),
      LINE_MS
    );

    return () => clearInterval(timer);
  }, [lines.length]);

  return (
    <View
      style={{
        backgroundColor: theme.color.card,
        borderCurve: "continuous",
        borderRadius: theme.radius.card,
        gap: 10,
        paddingHorizontal: theme.space.lg,
        paddingVertical: 14,
      }}
    >
      <View style={{ alignItems: "baseline", flexDirection: "row", gap: 8 }}>
        <Text
          numberOfLines={1}
          style={[theme.text.label, { color: theme.color.ink, flex: 1 }]}
        >
          {`${lines[line]}...`}
        </Text>
        {caption !== undefined && (
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {caption}
          </Text>
        )}
      </View>
      <Progress done={done} total={total} stepMs={stepMs} />
    </View>
  );
}

/**
 * A row still cooking, in the place the answer will take inside a grouped
 * card: a warm sheen sweeps across it and steam rises from its thumbnail.
 */
export const CookingSkeleton = memo(
  ({
    label,
    lines = 1,
    delay = 0,
    size = 44,
  }: {
    /** What the row will be: "Soir", "Plat 2". */
    label?: string;
    lines?: number;
    /** Staggers the sheen so a column of rows does not pulse as one. */
    delay?: number;
    /** The thumbnail side, the same as the rows it stands for. */
    size?: number;
  }) => {
    const theme = useTheme();
    const { t } = useTranslation();
    const [width, setWidth] = useState(0);
    const sweep = useSharedValue(0);

    useEffect(() => {
      sweep.value = withDelay(
        delay,
        withRepeat(
          withTiming(1, {
            duration: 1500,
            easing: Easing.inOut(Easing.ease),
            reduceMotion: ReduceMotion.System,
          }),
          -1,
          false,
          undefined,
          ReduceMotion.System
        )
      );
    }, [delay, sweep]);

    const sheen = useAnimatedStyle(() => ({
      transform: [{ translateX: (sweep.value * 2 - 1) * width }],
    }));
    const bar = {
      height: 10,
      borderRadius: 5,
      backgroundColor: theme.color.surface,
    };

    return (
      <View
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        accessibilityLabel={
          label === undefined
            ? t("planning.cookingLoader.preparing")
            : t("planning.cookingLoader.preparingLabel", { label })
        }
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: theme.space.md,
          paddingHorizontal: theme.space.lg,
          paddingVertical: 10,
          overflow: "hidden",
        }}
      >
        <View
          style={{
            width: size,
            height: size,
            borderRadius: 10,
            backgroundColor: theme.color.surface,
            overflow: "hidden",
          }}
        >
          <Steam x={size / 2 - 12} delay={delay} />
          <Steam x={size / 2 + 1} delay={delay + 700} />
        </View>
        <View style={{ flex: 1, gap: 7 }}>
          {label !== undefined && (
            <Text
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >
              {label}
            </Text>
          )}
          <View style={[bar, { height: 12, width: "68%" }]} />
          {Array.from({ length: lines }, (unused, index) => (
            <View
              key={index}
              style={[bar, { width: index === lines - 1 ? "42%" : "84%" }]}
            />
          ))}
        </View>
        <Animated.View
          pointerEvents="none"
          style={[
            { position: "absolute", top: 0, bottom: 0, left: 0, width },
            sheen,
          ]}
        >
          <LinearGradient
            colors={["transparent", "rgba(238, 139, 76, 0.16)", "transparent"]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={{ flex: 1 }}
          />
        </Animated.View>
      </View>
    );
  }
);
