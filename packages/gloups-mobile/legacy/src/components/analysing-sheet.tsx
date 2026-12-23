import { unitLabel } from "@gloups/contracts";
import type { EstimationItem } from "@gloups/contracts";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Image, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
  ZoomIn,
} from "react-native-reanimated";

import { Glass } from "@/components/glass";
import { useLanguageStore } from "@/i18n";
import { formatKcal } from "@/lib/format";
import { arrive } from "@/theme/motion";
import { useTheme } from "@/theme/use-theme";

/** How many lines are sketched before anything has come back. */
const SKETCHED = 3;

const Dot = ({ delay }: { delay: number }) => {
  const theme = useTheme();
  const lift = useSharedValue(0);

  useEffect(() => {
    lift.value = withDelay(
      delay,
      withRepeat(
        withTiming(1, {
          duration: 550,
          easing: Easing.inOut(Easing.ease),
          reduceMotion: ReduceMotion.System,
        }),
        -1,
        true,
        undefined,
        ReduceMotion.System
      )
    );
  }, [delay, lift]);

  const style = useAnimatedStyle(() => ({
    opacity: 0.45 + 0.55 * lift.value,
    transform: [{ translateY: -4 * lift.value }],
  }));

  return (
    <Animated.View
      style={[
        {
          backgroundColor: theme.color.accent,
          borderRadius: 999,
          height: 7,
          width: 7,
        },
        style,
      ]}
    />
  );
};

/** Fades whatever it holds in, once, on the way in. */
const Arriving = ({
  delay = 0,
  children,
}: {
  delay?: number;
  children: React.ReactNode;
}) => <Animated.View entering={arrive(delay)}>{children}</Animated.View>;

const Breathing = ({
  delay,
  children,
}: {
  delay: number;
  children: React.ReactNode;
}) => {
  const breath = useSharedValue(0);

  useEffect(() => {
    breath.value = withDelay(
      delay,
      withRepeat(
        withTiming(1, {
          duration: 800,
          easing: Easing.inOut(Easing.ease),
          reduceMotion: ReduceMotion.System,
        }),
        -1,
        true,
        undefined,
        ReduceMotion.System
      )
    );
  }, [breath, delay]);

  const style = useAnimatedStyle(() => ({
    opacity: 0.4 + 0.45 * breath.value,
  }));

  return <Animated.View style={style}>{children}</Animated.View>;
};

const ItemRow = ({
  item,
  divider,
}: {
  item: EstimationItem;
  divider: boolean;
}) => {
  const theme = useTheme();
  const language = useLanguageStore((state) => state.language);

  return (
    <Arriving>
      <View
        style={{
          alignItems: "center",
          borderTopColor: theme.color.line,
          borderTopWidth: divider ? StyleSheet.hairlineWidth : 0,
          flexDirection: "row",
          gap: theme.space.md,
          minHeight: 48,
          paddingRight: theme.space.lg,
          paddingVertical: 11,
        }}
      >
        <Text style={[theme.text.body, { color: theme.color.ink, flex: 1 }]}>
          {item.name}
        </Text>
        <Text
          style={[theme.text.caption, { color: theme.color.inkSecondary }]}
        >{`${item.quantity} ${language === "fr" ? item.unit : unitLabel(item.unit, item.quantity, language)}`}</Text>
        <Text
          style={[theme.text.body, { color: theme.color.inkSecondary }]}
        >{`${item.kcal}\u00A0cal`}</Text>
      </View>
    </Arriving>
  );
};

/**
 * A line not written yet, drawn at the size it will have. The shape of the
 * meal shows up before its figures do, which is what makes the wait short.
 */
const Sketch = ({ index, divider }: { index: number; divider: boolean }) => {
  const theme = useTheme();
  const widths: `${number}%`[] = ["72%", "54%", "63%"];

  return (
    <Breathing delay={index * 220}>
      <View
        style={{
          alignItems: "center",
          borderTopColor: theme.color.line,
          borderTopWidth: divider ? StyleSheet.hairlineWidth : 0,
          flexDirection: "row",
          gap: theme.space.md,
          minHeight: 48,
          paddingRight: theme.space.lg,
        }}
      >
        <View style={{ flex: 1 }}>
          <View
            style={{
              backgroundColor: theme.color.track,
              borderRadius: 999,
              height: 11,
              width: widths[index % widths.length],
            }}
          />
        </View>
        <View
          style={{
            backgroundColor: theme.color.track,
            borderRadius: 999,
            height: 11,
            width: 46,
          }}
        />
      </View>
    </Breathing>
  );
};

/** Scattered without ever moving: the same food keeps the same spot. */
const PINS: { top: `${number}%`; side: "left" | "right" }[] = [
  { side: "left", top: "16%" },
  { side: "right", top: "40%" },
  { side: "left", top: "58%" },
  { side: "right", top: "30%" },
  { side: "right", top: "70%" },
  { side: "left", top: "48%" },
];

/** Glass cannot arrive through a fade, so the pins grow in. */
const PIN_IN = ZoomIn.springify()
  .duration(520)
  .dampingRatio(0.8)
  .reduceMotion(ReduceMotion.System);

/**
 * The wait, spent on the photo rather than on a spinner: each food that comes
 * back pins itself where it was seen, in glass like Live Text, and the total
 * climbs in the capsule below. It also says what was recognised, which is the
 * fastest way to notice what was missed.
 */
const OnThePhoto = ({
  photo,
  items,
}: {
  photo: string;
  items: EstimationItem[];
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const runningTotal = items.reduce((total, item) => total + item.kcal, 0);

  return (
    <View
      style={{
        aspectRatio: 3 / 4,
        backgroundColor: theme.overlay.camera,
        borderCurve: "continuous",
        borderRadius: theme.radius.card,
        overflow: "hidden",
      }}
    >
      <Image
        source={{ uri: `data:image/jpeg;base64,${photo}` }}
        style={StyleSheet.absoluteFill}
        resizeMode="cover"
      />

      {items.map((item, index) => {
        const pin = PINS[index % PINS.length];

        return (
          <Animated.View
            key={`${item.name}-${index}`}
            entering={PIN_IN}
            style={{
              left: pin.side === "left" ? 16 : undefined,
              maxWidth: "72%",
              position: "absolute",
              right: pin.side === "right" ? 16 : undefined,
              top: pin.top,
            }}
          >
            <Glass
              style={{
                borderRadius: theme.radius.pill,
                paddingHorizontal: 12,
                paddingVertical: 7,
              }}
            >
              <Text
                numberOfLines={1}
                style={[theme.text.meta, { color: theme.color.ink }]}
              >
                {`${item.name} · ${formatKcal(item.kcal)}\u00A0cal`}
              </Text>
            </Glass>
          </Animated.View>
        );
      })}

      <View
        style={{
          alignItems: "center",
          bottom: theme.space.lg,
          left: 0,
          position: "absolute",
          right: 0,
        }}
      >
        <Glass
          style={{
            alignItems: "center",
            borderRadius: theme.radius.pill,
            flexDirection: "row",
            gap: 10,
            minHeight: 48,
            paddingHorizontal: 18,
          }}
        >
          {items.length === 0 ? (
            <>
              <View style={{ flexDirection: "row", gap: 4 }}>
                <Dot delay={0} />
                <Dot delay={160} />
                <Dot delay={320} />
              </View>
              <Text style={[theme.text.label, { color: theme.color.ink }]}>
                {t("logging.analysingSheet.lookingAtPlate")}
              </Text>
            </>
          ) : (
            <View
              style={{ alignItems: "baseline", flexDirection: "row", gap: 6 }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                style={[
                  theme.text.figure,
                  { color: theme.color.ink, flexShrink: 1 },
                ]}
              >
                {formatKcal(runningTotal)}
              </Text>
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
                {t("logging.analysingSheet.calGoingOn")}
              </Text>
            </View>
          )}
        </Glass>
      </View>
    </View>
  );
};

export const AnalysingSheet = ({
  what,
  photo,
  items,
}: {
  what?: string;
  /** The shot being read, as base64: the wait happens on top of it. */
  photo?: string | null;
  items: EstimationItem[];
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const runningTotal = items.reduce((total, item) => total + item.kcal, 0);

  if (photo !== undefined && photo !== null) {
    return (
      <View
        accessible
        accessibilityLabel={t("logging.analysingSheet.busy")}
        accessibilityState={{ busy: true }}
        style={{
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.sm,
        }}
      >
        <OnThePhoto photo={photo} items={items} />
      </View>
    );
  }

  return (
    <View
      accessible
      accessibilityLabel={t("logging.analysingSheet.busy")}
      accessibilityState={{ busy: true }}
      style={{
        gap: theme.space.lg,
        paddingHorizontal: theme.space.screen,
        paddingTop: theme.space.lg,
      }}
    >
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: 10,
          paddingHorizontal: theme.space.xs,
        }}
      >
        <View style={{ flexDirection: "row", gap: 4 }}>
          <Dot delay={0} />
          <Dot delay={160} />
          <Dot delay={320} />
        </View>
        <Text style={[theme.text.heading, { color: theme.color.ink }]}>
          {items.length === 0
            ? t("logging.analysingSheet.looking")
            : t("logging.analysingSheet.continuing")}
        </Text>
      </View>

      {what !== undefined && items.length === 0 && (
        <Text
          style={[
            theme.text.body,
            {
              color: theme.color.inkSecondary,
              paddingHorizontal: theme.space.xs,
            },
          ]}
        >
          {t("logging.analysingSheet.quoted", { what })}
        </Text>
      )}

      <View
        style={{
          backgroundColor: theme.color.card,
          borderCurve: "continuous",
          borderRadius: theme.radius.card,
          overflow: "hidden",
          paddingLeft: theme.space.lg,
        }}
      >
        {items.map((item, index) => (
          <ItemRow
            key={`${item.name}-${index}`}
            item={item}
            divider={index > 0}
          />
        ))}
        {Array.from(
          { length: Math.max(0, SKETCHED - items.length) },
          (_, index) => (
            <Sketch
              key={`sketch-${index}`}
              index={items.length + index}
              divider={items.length + index > 0}
            />
          )
        )}
        {items.length > 0 && (
          <View
            style={{
              alignItems: "center",
              borderTopColor: theme.color.line,
              borderTopWidth: StyleSheet.hairlineWidth,
              flexDirection: "row",
              justifyContent: "space-between",
              minHeight: 56,
              paddingRight: theme.space.lg,
            }}
          >
            <Text
              style={[theme.text.label, { color: theme.color.inkSecondary }]}
            >
              {t("logging.analysingSheet.runningTotal")}
            </Text>
            <View
              style={{ alignItems: "baseline", flexDirection: "row", gap: 5 }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                style={[
                  theme.text.figure,
                  { color: theme.color.ink, flexShrink: 1 },
                ]}
              >
                {formatKcal(runningTotal)}
              </Text>
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
                cal
              </Text>
            </View>
          </View>
        )}
      </View>
    </View>
  );
};
