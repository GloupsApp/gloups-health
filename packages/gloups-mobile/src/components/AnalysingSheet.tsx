import { unitLabel, type EstimationItem } from "@gloups/contracts";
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

import { Glass } from "@/components/Glass";
import { useLanguageStore } from "@/i18n";
import { formatKcal } from "@/lib/format";
import { arrive } from "@/theme/motion";
import { useTheme } from "@/theme/useTheme";

/** How many lines are sketched before anything has come back. */
const SKETCHED = 3;

function Dot({ delay }: { delay: number }) {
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
          width: 7,
          height: 7,
          borderRadius: 999,
          backgroundColor: theme.color.accent,
        },
        style,
      ]}
    />
  );
}

/** Fades whatever it holds in, once, on the way in. */
function Arriving({
  delay = 0,
  children,
}: {
  delay?: number;
  children: React.ReactNode;
}) {
  return <Animated.View entering={arrive(delay)}>{children}</Animated.View>;
}

function Breathing({
  delay,
  children,
}: {
  delay: number;
  children: React.ReactNode;
}) {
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
}

function ItemRow({
  item,
  divider,
}: {
  item: EstimationItem;
  divider: boolean;
}) {
  const theme = useTheme();
  const language = useLanguageStore((state) => state.language);

  return (
    <Arriving>
      <View
        style={{
          minHeight: 48,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.space.md,
          paddingRight: theme.space.lg,
          paddingVertical: 11,
          borderTopWidth: divider ? StyleSheet.hairlineWidth : 0,
          borderTopColor: theme.color.line,
        }}
      >
        <Text style={[theme.text.body, { flex: 1, color: theme.color.ink }]}>
          {item.name}
        </Text>
        <Text
          style={[theme.text.caption, { color: theme.color.inkSecondary }]}
        >{`${item.quantity} ${language === "fr" ? item.unit : unitLabel(item.unit, item.quantity, language)}`}</Text>
        <Text
          style={[theme.text.body, { color: theme.color.inkSecondary }]}
        >{`${item.kcal}\u00a0cal`}</Text>
      </View>
    </Arriving>
  );
}

/**
 * A line not written yet, drawn at the size it will have. The shape of the
 * meal shows up before its figures do, which is what makes the wait short.
 */
function Sketch({ index, divider }: { index: number; divider: boolean }) {
  const theme = useTheme();
  const widths: `${number}%`[] = ["72%", "54%", "63%"];

  return (
    <Breathing delay={index * 220}>
      <View
        style={{
          minHeight: 48,
          flexDirection: "row",
          alignItems: "center",
          gap: theme.space.md,
          paddingRight: theme.space.lg,
          borderTopWidth: divider ? StyleSheet.hairlineWidth : 0,
          borderTopColor: theme.color.line,
        }}
      >
        <View style={{ flex: 1 }}>
          <View
            style={{
              width: widths[index % widths.length],
              height: 11,
              borderRadius: 999,
              backgroundColor: theme.color.track,
            }}
          />
        </View>
        <View
          style={{
            width: 46,
            height: 11,
            borderRadius: 999,
            backgroundColor: theme.color.track,
          }}
        />
      </View>
    </Breathing>
  );
}

/** Scattered without ever moving: the same food keeps the same spot. */
const PINS: { top: `${number}%`; side: "left" | "right" }[] = [
  { top: "16%", side: "left" },
  { top: "40%", side: "right" },
  { top: "58%", side: "left" },
  { top: "30%", side: "right" },
  { top: "70%", side: "right" },
  { top: "48%", side: "left" },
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
function OnThePhoto({
  photo,
  items,
}: {
  photo: string;
  items: EstimationItem[];
}) {
  const theme = useTheme();
  const { t } = useTranslation();
  const runningTotal = items.reduce((total, item) => total + item.kcal, 0);

  return (
    <View
      style={{
        borderRadius: theme.radius.card,
        borderCurve: "continuous",
        overflow: "hidden",
        aspectRatio: 3 / 4,
        backgroundColor: theme.overlay.camera,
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
              position: "absolute",
              top: pin.top,
              left: pin.side === "left" ? 16 : undefined,
              right: pin.side === "right" ? 16 : undefined,
              maxWidth: "72%",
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
                {`${item.name} · ${formatKcal(item.kcal)}\u00a0cal`}
              </Text>
            </Glass>
          </Animated.View>
        );
      })}

      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: theme.space.lg,
          alignItems: "center",
        }}
      >
        <Glass
          style={{
            minHeight: 48,
            borderRadius: theme.radius.pill,
            paddingHorizontal: 18,
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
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
              style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                style={[
                  theme.text.figure,
                  { flexShrink: 1, color: theme.color.ink },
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
}

export function AnalysingSheet({
  what,
  photo,
  items,
}: {
  what?: string;
  /** The shot being read, as base64: the wait happens on top of it. */
  photo?: string | null;
  items: EstimationItem[];
}) {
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
        paddingHorizontal: theme.space.screen,
        paddingTop: theme.space.lg,
        gap: theme.space.lg,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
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
              paddingHorizontal: theme.space.xs,
              color: theme.color.inkSecondary,
            },
          ]}
        >
          {t("logging.analysingSheet.quoted", { what })}
        </Text>
      )}

      <View
        style={{
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.card,
          borderCurve: "continuous",
          paddingLeft: theme.space.lg,
          overflow: "hidden",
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
              minHeight: 56,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingRight: theme.space.lg,
              borderTopWidth: StyleSheet.hairlineWidth,
              borderTopColor: theme.color.line,
            }}
          >
            <Text
              style={[theme.text.label, { color: theme.color.inkSecondary }]}
            >
              {t("logging.analysingSheet.runningTotal")}
            </Text>
            <View
              style={{ flexDirection: "row", alignItems: "baseline", gap: 5 }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                style={[
                  theme.text.figure,
                  { flexShrink: 1, color: theme.color.ink },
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
}
