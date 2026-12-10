import { router } from "expo-router";
import { memo, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle } from "react-native-svg";
import { create } from "zustand";

import { CoachButton } from "@/components/coach-button";
import { Eyebrow } from "@/components/eyebrow";
import { Glass } from "@/components/glass";
import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { dateFormat, useLocale } from "@/i18n/format";
import { formatKcal } from "@/lib/format";
import { useNow } from "@/lib/now";
import { settle } from "@/theme/motion";
import { useTheme } from "@/theme/use-theme";

const TITLE_DATE: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "long",
  weekday: "long",
};

/** How far the large title scrolls before the compact bar takes its place. */
export const TITLE_GONE = 64;

/** The compact bar's height, which "Mangé" scrolls the meals clear of. */
export const BAR = 52;

/** Whether the large title has scrolled away; only the compact bar listens, so the list never redraws for it. */
export const useCompact = create(() => false);

const openJournal = () => router.push("/history");

/** The journal, as a glass circle beside the coach. */
const JournalButton = () => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <Tap
      onPress={openJournal}
      accessibilityLabel={t("home.today.journal.label")}
      accessibilityHint={t("home.today.journal.hint")}
    >
      <Glass
        interactive
        fallback={theme.color.card}
        style={{
          alignItems: "center",
          borderRadius: 22,
          height: 44,
          justifyContent: "center",
          width: 44,
        }}
      >
        <Icon name="book" size={19} color={theme.color.ink} />
      </Glass>
    </Tap>
  );
};

/**
 * Where the large title was, once it has scrolled away: the journal, what is
 * left of the day in a capsule that brings the top back, and the coach.
 */
const CompactBarComponent = ({
  remaining,
  ratio,
  onTop,
}: {
  remaining: number;
  ratio: number;
  onTop: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const compact = useCompact();
  const kcal = formatKcal(Math.abs(remaining));
  // Glass mounted at opacity 0 never draws, so the bar slides rather than fades.
  const hidden = -(insets.top + BAR + 1);
  const shift = useSharedValue(hidden);
  useEffect(() => {
    shift.value = withSpring(compact ? 0 : hidden, settle);
  }, [compact, hidden, shift]);

  const slide = useAnimatedStyle(() => ({
    transform: [{ translateY: shift.value }],
  }));

  const size = 26;
  const radius = (size - 5) / 2;
  const circumference = 2 * Math.PI * radius;

  return (
    <Animated.View
      pointerEvents={compact ? "box-none" : "none"}
      accessibilityElementsHidden={!compact}
      importantForAccessibility={compact ? "auto" : "no-hide-descendants"}
      style={[
        {
          alignItems: "center",
          // Opaque: glass controls over glass turn muddy, and the day must never read through.
          backgroundColor: theme.color.background,
          borderBottomColor: theme.color.line,
          borderBottomWidth: StyleSheet.hairlineWidth,
          flexDirection: "row",
          height: insets.top + BAR,
          justifyContent: "space-between",
          left: 0,
          paddingHorizontal: theme.space.screen,
          paddingTop: insets.top,
          position: "absolute",
          right: 0,
          top: 0,
        },
        slide,
      ]}
    >
      <JournalButton />
      <Tap
        style={{ flexShrink: 1 }}
        onPress={onTop}
        accessibilityLabel={
          remaining < 0
            ? t("home.today.compact.overLabel", { kcal })
            : t("home.today.compact.leftLabel", { kcal })
        }
        accessibilityHint={t("home.today.compact.hint")}
      >
        <Glass
          interactive
          fallback={theme.color.card}
          style={{
            alignItems: "center",
            borderRadius: 22,
            flexDirection: "row",
            flexShrink: 1,
            gap: 8,
            height: 44,
            paddingLeft: 9,
            paddingRight: 16,
          }}
        >
          <Svg width={size} height={size}>
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={theme.color.accent}
              strokeOpacity={0.18}
              strokeWidth={5}
            />
            {ratio > 0 && (
              <Circle
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={theme.color.accent}
                strokeWidth={5}
                strokeLinecap="round"
                strokeDasharray={[circumference * ratio, circumference]}
                originX={size / 2}
                originY={size / 2}
                rotation={-90}
              />
            )}
          </Svg>
          <Text
            maxFontSizeMultiplier={1.3}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
            style={[
              theme.text.label,
              { color: theme.color.ink, flexShrink: 1 },
            ]}
          >
            {remaining < 0
              ? t("home.today.compact.over", { kcal })
              : t("home.today.compact.left", { kcal })}
          </Text>
        </Glass>
      </Tap>
      <CoachButton />
    </Animated.View>
  );
};

export const CompactBar = memo(CompactBarComponent);

/** The date, then the large title with the journal and the coach on its row, as on every tab. */
export const TodayTitle = () => {
  const theme = useTheme();
  const { t } = useTranslation();
  const locale = useLocale();
  const now = useNow();

  return (
    <View style={{ paddingHorizontal: theme.space.screen }}>
      <Eyebrow>{dateFormat(TITLE_DATE, locale).format(now)}</Eyebrow>
      <View
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: theme.space.sm,
        }}
      >
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={[theme.text.title, { color: theme.color.ink, flex: 1 }]}
        >
          {t("home.today.title")}
        </Text>
        <JournalButton />
        <CoachButton />
      </View>
    </View>
  );
};

/** The shape of the day while it is read for the first time: the title, the ring card, then a group of meals. */
export const TodaySkeleton = () => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View
      accessibilityLabel={t("home.today.loading")}
      style={{ paddingTop: theme.space.sm }}
    >
      <TodayTitle />
      <View
        style={{
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.card,
          height: 264,
          marginHorizontal: theme.space.screen,
          marginTop: theme.space.md,
        }}
      />
      <View
        style={{
          backgroundColor: theme.color.track,
          borderRadius: 6,
          height: 12,
          marginHorizontal: 2 * theme.space.screen,
          marginTop: 28,
          width: 90,
        }}
      />
      <View
        style={{
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.card,
          height: 128,
          marginHorizontal: theme.space.screen,
          marginTop: theme.space.sm,
        }}
      />
    </View>
  );
};
