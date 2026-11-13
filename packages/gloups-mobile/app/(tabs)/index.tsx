import { groupByMoment } from "@gloups/contracts";
import type {
  DaySummary,
  Meal,
  MealType,
  MomentGroup,
  PlannedMeal,
} from "@gloups/contracts";
import { router, useFocusEffect } from "expo-router";
import {
  Fragment,
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  AppState,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
} from "react-native";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import Animated, {
  FadeOut,
  LinearTransition,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  ZoomIn,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle } from "react-native-svg";
import { create } from "zustand";
import { useShallow } from "zustand/react/shallow";

import { AbsentMoment, DUE_HOUR } from "@/components/absent-moment";
import { AnimatedNumber } from "@/components/animated-number";
import { BudgetNotice } from "@/components/budget-notice";
import { Button } from "@/components/button";
import { CalorieRing } from "@/components/calorie-ring";
import { CoachButton } from "@/components/coach-button";
import { DayTotal } from "@/components/day-total";
import { EmptyJournal } from "@/components/empty-journal";
import { Eyebrow } from "@/components/eyebrow";
import { Glass } from "@/components/glass";
import { Icon } from "@/components/icon";
import { MealCard, ROW_INSET } from "@/components/meal-card";
import { PlannedCard } from "@/components/planned-card";
import { PlannedSheet } from "@/components/planned-sheet";
import { RemindersOffer } from "@/components/reminders-offer";
import { Tap } from "@/components/tap";
import { showToast } from "@/components/toast";
import { useHealthSync } from "@/health/use-health-sync";
import { dateFormat, useLocale } from "@/i18n/format";
import { formatCalories, formatKcal, formatMealType } from "@/lib/format";
import { announceLogged } from "@/lib/logged";
import { useNow } from "@/lib/now";
import { syncReminders } from "@/notify/reminders";
import { CONSENT_VERSION, rememberHealthConsent } from "@/privacy/consent";
import type { DroppedEntry } from "@/queue/pending";
import { sendOrQueue, useAnalysisStore } from "@/store/analysis";
import { useDayStore, todayKey } from "@/store/day";
import type { Trouble } from "@/store/day";
import { useHistoryStore, groupByDay } from "@/store/history";
import type { DayGroup } from "@/store/history";
import { quotaLabel, useMeStore } from "@/store/me";
import type { Quota } from "@/store/me";
import { usePlannedStore } from "@/store/planned";
import { useShoppingStore } from "@/store/shopping";
import { arrive, settle, STAGGER_MS } from "@/theme/motion";
import type { Theme } from "@/theme/tokens";
import { useTheme } from "@/theme/use-theme";

const TITLE_DATE: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "long",
  weekday: "long",
};

const MOMENT_ORDER: Record<MealType, number> = {
  breakfast: 0,
  dinner: 3,
  lunch: 1,
  snack: 2,
};

/** Days a breakfast has to come back on, among the recent ones, to be the usual one. */
const USUAL_DAYS = 3;

/** How far the large title scrolls before the compact bar takes its place. */
const TITLE_GONE = 64;

/** The compact bar's height, which "Mangé" scrolls the meals clear of. */
const BAR = 52;

/** A meal noted once the day has already arrived pops in rather than rising. */
const POP_IN = ZoomIn.withInitialValues({ transform: [{ scale: 0.96 }] })
  .springify()
  .duration(520)
  .dampingRatio(0.8)
  .reduceMotion(ReduceMotion.System);

const FADE_OUT = FadeOut.reduceMotion(ReduceMotion.System);

const REFLOW = LinearTransition.springify()
  .duration(520)
  .dampingRatio(0.8)
  .reduceMotion(ReduceMotion.System);

type EarlierDay = DayGroup & { data: Meal[] };

const NO_DAYS: EarlierDay[] = [];

const openMeal = (id: string) =>
  router.push({ params: { id }, pathname: "/meal/[id]" });

const openJournal = () => router.push("/history");

const reloadToday = () => {
  void useDayStore.getState().load(todayKey());
};

/** A reading from Santé moves the profile weight, and the objective with it. */
const reloadAfterSync = () => {
  reloadToday();
  void useMeStore.getState().load();
};

/** A queue that sent something changed the day, so the day is read again. */
const reloadIfSent = (sent: number) => {
  if (sent > 0) {
    reloadToday();
  }
};

/** Sends the waiting queue, then reads the day again if anything landed. */
const flushAndReload = async () => {
  reloadIfSent(await useAnalysisStore.getState().flushQueue());
};

/**
 * Logs a usual meal again, once at a time: a second tap while the first is on
 * its way does nothing.
 */
const repeatUsual = async (
  adding: { current: boolean },
  meal: Meal,
  repeatFailed: (title: string) => string
) => {
  if (adding.current) {
    return;
  }

  adding.current = true;

  try {
    const result = await sendOrQueue(`/meals/${meal.id}/repeat`, {
      mealType: meal.mealType,
    });

    if (result.status === "error") {
      showToast(repeatFailed(meal.title));

      return;
    }

    announceLogged(result);
  } finally {
    adding.current = false;
  }
};

/** The free plan's counter, once one analysis or none is left. */
const lowQuota = (tier: "free" | "paid", analyses: Quota | null) =>
  tier === "free" && analyses !== null && (analyses.remaining ?? 3) <= 1
    ? quotaLabel(analyses)
    : null;

/** Whether the evening is still a question: late enough, room left, and no dinner eaten or planned. */
const eveningOpen = (summary: DaySummary, hour: number) =>
  hour >= 16 &&
  summary.meals.length > 0 &&
  summary.remainingKcal >= 150 &&
  !summary.planned.some((meal) => meal.mealType === "dinner") &&
  summary.meals.every((meal) => meal.mealType !== "dinner");

/** The style every banner above the ring shares. */
const bannerStyle = (theme: Theme) =>
  ({
    alignItems: "center",
    backgroundColor: theme.color.card,
    borderRadius: theme.radius.card,
    flexDirection: "row",
    gap: theme.space.md,
    marginHorizontal: theme.space.screen,
    marginTop: theme.space.md,
    paddingLeft: theme.space.lg,
    paddingRight: theme.space.sm,
    paddingVertical: theme.space.md,
  }) as const;

/** Whether the large title has scrolled away; only the compact bar listens, so the list never redraws for it. */
const useCompact = create(() => false);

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

const CompactBar = memo(CompactBarComponent);

/** Between two meals of a past day, inset past the thumbnails like the rows above. */
const EarlierSeparator = () => {
  const theme = useTheme();

  return (
    <View
      style={{
        backgroundColor: theme.color.card,
        marginHorizontal: theme.space.screen,
      }}
    >
      <View
        style={{
          backgroundColor: theme.color.line,
          height: StyleSheet.hairlineWidth,
          marginLeft: ROW_INSET,
        }}
      />
    </View>
  );
};

/** The date, then the large title with the journal and the coach on its row, as on every tab. */
const TodayTitle = () => {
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
const TodaySkeleton = () => {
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

/** The day could not be read and nothing was kept of it: why, and a way to try again. */
const TodayTrouble = ({ trouble }: { trouble: Trouble | null }) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View
      style={{
        alignItems: "center",
        gap: 16,
        paddingHorizontal: 30,
        paddingTop: 120,
      }}
    >
      <Text
        style={[
          theme.text.heading,
          { color: theme.color.ink, textAlign: "center" },
        ]}
      >
        {t("home.today.trouble.title")}
      </Text>
      {/* Which of the three it is decides what the person can do about it. */}
      <Text
        style={[
          theme.text.bodyStrong,
          { color: theme.color.inkSecondary, textAlign: "center" },
        ]}
      >
        {t(`home.today.trouble.${trouble ?? "unknown"}`)}
      </Text>
      <Button
        label={t("common.retry")}
        variant="secondary"
        onPress={reloadToday}
      />
    </View>
  );
};

/** The day on screen is the one kept from before: why it may be out of date. */
const StaleBanner = ({ trouble }: { trouble: Trouble | null }) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <View style={bannerStyle(theme)}>
      <Icon name="offline" size={20} color={theme.color.inkSecondary} />
      <View style={{ flex: 1, gap: 1, paddingRight: theme.space.sm }}>
        <Text style={[theme.text.label, { color: theme.color.ink }]}>
          {trouble === "network"
            ? t("home.today.stale.offlineTitle")
            : t("home.today.stale.serverTitle")}
        </Text>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {trouble === "network"
            ? t("home.today.stale.offlineBody")
            : t("home.today.stale.serverBody")}
        </Text>
      </View>
    </View>
  );
};

/** Meals still waiting in the queue, with a way to send them now or give up on them. */
const PendingBanner = ({
  count,
  onSend,
  onForget,
}: {
  count: number;
  onSend: () => void;
  onForget: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  if (count <= 0) {
    return null;
  }

  return (
    <View style={bannerStyle(theme)}>
      <Icon name="clock" size={20} color={theme.color.inkSecondary} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[theme.text.label, { color: theme.color.ink }]}>
          {t("home.today.pending.title", { count })}
        </Text>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {count === 1
            ? t("home.today.pending.bodyOne")
            : t("home.today.pending.bodyMany")}
        </Text>
      </View>
      {/* A banner that only waits is a banner nobody can do anything
          about: sending again, or giving up, are both a tap away. */}
      <Tap
        onPress={onSend}
        accessibilityLabel={t("home.today.pending.sendNow")}
        style={{
          justifyContent: "center",
          minHeight: 44,
          paddingHorizontal: theme.space.sm,
        }}
      >
        <Text style={[theme.text.meta, { color: theme.color.accentText }]}>
          {t("home.today.pending.send")}
        </Text>
      </Tap>
      <Tap
        onPress={() =>
          Alert.alert(
            t("home.today.pending.forgetTitle"),
            t("home.today.pending.forgetMessage"),
            [
              { style: "cancel", text: t("common.cancel") },
              {
                onPress: onForget,
                style: "destructive",
                text: t("home.today.pending.forget"),
              },
            ]
          )
        }
        accessibilityLabel={t("home.today.pending.forgetLabel")}
        style={{
          justifyContent: "center",
          minHeight: 44,
          paddingHorizontal: theme.space.sm,
        }}
      >
        <Text style={[theme.text.meta, { color: theme.color.inkSecondary }]}>
          {t("home.today.pending.forget")}
        </Text>
      </Tap>
    </View>
  );
};

/** Meals the queue had to drop, and why, until the person has seen it. */
const DroppedBanner = ({
  dropped,
  onDismiss,
}: {
  dropped: DroppedEntry[];
  onDismiss: () => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();

  if (dropped.length === 0) {
    return null;
  }

  return (
    <View style={bannerStyle(theme)}>
      <Icon name="warning" size={20} color={theme.color.inkSecondary} />
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[theme.text.label, { color: theme.color.ink }]}>
          {dropped.length === 1
            ? t("home.today.dropped.titleOne")
            : t("home.today.dropped.titleMany", {
                count: dropped.length,
              })}
        </Text>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {dropped.length === 1
            ? t("home.today.dropped.bodyOne", {
                reason:
                  dropped[0].reason === "expired"
                    ? t("home.today.dropped.expired")
                    : t("home.today.dropped.refused"),
              })
            : t("home.today.dropped.bodyMany")}
        </Text>
      </View>
      <Tap
        onPress={onDismiss}
        style={{
          justifyContent: "center",
          minHeight: 44,
          paddingHorizontal: theme.space.sm,
        }}
      >
        <Text style={[theme.text.meta, { color: theme.color.accentText }]}>
          {t("home.today.dropped.gotIt")}
        </Text>
      </Tap>
    </View>
  );
};

/** One row toward the kitchen tab when the evening is still a question. */
const EveningOffer = ({ summary }: { summary: DaySummary }) => {
  const theme = useTheme();
  const { t } = useTranslation();

  return (
    <Tap
      onPress={() => router.push("/cuisine")}
      accessibilityLabel={t("home.today.evening.label")}
      style={[bannerStyle(theme), { minHeight: 64 }]}
    >
      <View
        style={{
          alignItems: "center",
          backgroundColor: theme.color.accent,
          borderRadius: 8,
          height: 30,
          justifyContent: "center",
          width: 30,
        }}
      >
        <Icon name="forkKnife" size={16} color={theme.color.onPrimary} />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <Text style={[theme.text.label, { color: theme.color.ink }]}>
          {t("home.today.evening.title")}
        </Text>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {t("home.today.evening.body", {
            kcal: formatKcal(summary.remainingKcal),
          })}
        </Text>
      </View>
      <Text style={[theme.text.meta, { color: theme.color.accentText }]}>
        {t("home.today.evening.see")}
      </Text>
      <Icon
        name="chevron"
        size={13}
        weight="bold"
        color={theme.color.inkTertiary}
      />
    </Tap>
  );
};

/** A counter that talks every day is noise; it matters at the end. */
const QuotaLink = ({ quota }: { quota: string | null }) => {
  const theme = useTheme();
  const { t } = useTranslation();

  if (quota === null) {
    return null;
  }

  return (
    <Tap
      onPress={() =>
        router.push({ params: { reason: "low" }, pathname: "/paywall" })
      }
      accessibilityLabel={t("home.today.quota.label", { quota })}
      style={{
        justifyContent: "center",
        minHeight: 44,
        paddingHorizontal: 2 * theme.space.screen,
      }}
    >
      <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
        {`${quota}. `}
        <Text style={[theme.text.meta, { color: theme.color.accentText }]}>
          {t("home.today.quota.see")}
        </Text>
      </Text>
    </Tap>
  );
};

/** What the list shows while the day is first read: why it failed, or its shape. */
const todayFallback = (status: string, trouble: Trouble | null) =>
  status === "error" ? <TodayTrouble trouble={trouble} /> : <TodaySkeleton />;

/** The end of the journal: a spinner while older days load, a last line once there are none. */
const journalFooter = (
  theme: Theme,
  loadingMore: boolean,
  ended: boolean,
  endLabel: string
) => {
  if (loadingMore) {
    return (
      <ActivityIndicator
        color={theme.color.accent}
        style={{ marginTop: theme.space.xl }}
      />
    );
  }

  // No footer at all until the last of the days has come.
  return ended ? (
    <Text
      style={[
        theme.text.caption,
        {
          color: theme.color.inkSecondary,
          marginTop: theme.space.xl,
          textAlign: "center",
        },
      ]}
    >
      {endLabel}
    </Text>
  ) : undefined;
};

const TodayScreen = () => {
  const theme = useTheme();
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const list = useRef<SectionList<Meal, EarlierDay>>(null);
  const summary = useDayStore((state) => state.summary);
  const status = useDayStore((state) => state.status);
  const trouble = useDayStore((state) => state.trouble);

  const { seenAdjustment, undoAdjustment, answerHunger, setFasted } =
    useDayStore(
      useShallow((state) => ({
        answerHunger: state.answerHunger,
        seenAdjustment: state.seenAdjustment,
        setFasted: state.setFasted,
        undoAdjustment: state.undoAdjustment,
      }))
    );

  // The first meals of the day rise in turn; one noted later just appears.
  // The day the first meals came with; any later one has arrived already.
  const [firstMeals, setFirstMeals] = useState<typeof summary>(null);

  if (firstMeals === null && summary !== null && summary.meals.length > 0) {
    setFirstMeals(summary);
  }

  const arrived = firstMeals !== null && firstMeals !== summary;
  let order = 0;

  const consentVersion = useMeStore((state) => state.healthConsentVersion);

  const { meStatus, profile, tier, analyses } = useMeStore(
    useShallow((state) => ({
      analyses: state.analyses,
      meStatus: state.status,
      profile: state.profile,
      tier: state.tier,
    }))
  );

  const { past, objectives, nextBefore, loadingMore } = useHistoryStore(
    useShallow((state) => ({
      loadingMore: state.loadingMore,
      nextBefore: state.nextBefore,
      objectives: state.objectives,
      past: state.meals,
    }))
  );

  const loadMore = useHistoryStore((state) => state.loadMore);

  // The breakfast or the dessert eaten the same way day after day waits in
  // dashes, one tap from the journal. The breakfast is not asked once the day
  // has moved on to lunch, the dessert only once dinner is in.
  const usual = useMemo(() => {
    if (summary === null) {
      return [];
    }

    const dinners = summary.meals.filter((meal) => meal.mealType === "dinner");
    const dinnerAt = Math.min(...dinners.map((meal) => meal.eatenAt.getTime()));

    const open = {
      breakfast:
        summary.meals.every((meal) => meal.mealType === "snack") &&
        !summary.planned.some((meal) => meal.mealType === "breakfast") &&
        // Only today's word counts: a breakfast logged day after day beats a
        // profile that says it is usually skipped.
        !summary.fasted.includes("breakfast"),
      snack:
        dinners.length > 0 &&
        !summary.meals.some(
          (meal) =>
            meal.mealType === "snack" && meal.eatenAt.getTime() >= dinnerAt
        ) &&
        !summary.planned.some((meal) => meal.mealType === "snack"),
    };

    if (!open.breakfast && !open.snack) {
      return [];
    }

    const today = todayKey();
    // Newest first, so the first meal of each title is the one to copy.
    const byTitle = new Map<string, { meal: Meal; days: Set<string> }>();

    for (const meal of past) {
      if (
        (meal.mealType !== "breakfast" && meal.mealType !== "snack") ||
        !open[meal.mealType]
      ) {
        continue;
      }

      if (meal.status !== "analyzed") {
        continue;
      }

      const day = todayKey(meal.eatenAt);

      if (day === today) {
        continue;
      }

      const key = `${meal.mealType}:${meal.title.toLowerCase().replaceAll(/[^a-z0-9]+/gu, "")}`;
      const seen = byTitle.get(key);

      if (seen === undefined) {
        byTitle.set(key, { days: new Set([day]), meal });
      } else {
        seen.days.add(day);
      }
    }

    return [...byTitle.values()].flatMap((entry) =>
      entry.days.size >= USUAL_DAYS ? [entry.meal] : []
    );
  }, [summary, past]);

  // Today comes from the summary, which carries its objective and its ring.
  // Everything below is what came before, so today's own group is dropped.
  const earlier = useMemo<EarlierDay[]>(() => {
    const today = todayKey();

    return groupByDay(past)
      .filter((group) => group.date !== today)
      .map((group) => ({ ...group, data: group.meals }));
  }, [past]);

  const now = useNow();
  const hour = now.getHours();
  const skipped = profile?.skippedMoments;
  const returning = earlier.length > 0;

  // A planned meal sits in its own moment, above what is already eaten when
  // that moment is still ahead: the journal reads latest first.
  const moments = useMemo(() => {
    if (summary === null) {
      return [];
    }

    type Group = MomentGroup & {
      planned: PlannedMeal[];
      usual: Meal[];
      absent: "fasted" | "missing" | null;
    };

    const eaten: Group[] = groupByMoment(summary.meals).map((group) => ({
      ...group,
      absent: null,
      planned: [],
      usual: [],
    }));

    const ahead: Group[] = [];

    for (const meal of summary.planned) {
      const group =
        eaten.find((candidate) => candidate.mealType === meal.mealType) ??
        ahead.find((candidate) => candidate.mealType === meal.mealType);

      if (group === undefined) {
        ahead.push({
          absent: null,
          mealType: meal.mealType,
          meals: [],
          planned: [meal],
          totalKcal: 0,
          usual: [],
        });
      } else {
        group.planned.push(meal);
      }
    }

    // Never into an eaten section: the dessert goes above dinner, not into the afternoon's snacks.
    for (const meal of usual) {
      const group = ahead.find(
        (candidate) => candidate.mealType === meal.mealType
      );

      if (group === undefined) {
        ahead.push({
          absent: null,
          mealType: meal.mealType,
          meals: [],
          planned: [],
          totalKcal: 0,
          usual: [meal],
        });
      } else {
        group.usual.push(meal);
      }
    }

    ahead.sort(
      (left, right) =>
        MOMENT_ORDER[right.mealType] - MOMENT_ORDER[left.mealType]
    );
    const all = [...ahead, ...eaten];

    // A meal that did not happen takes the place its moment has in the day,
    // under the ones that come after it, since the journal reads latest first.
    // Someone with no day before this one may not have had the app at breakfast.
    // SAFETY: DUE_HOUR is a record keyed by meal type, so each of its keys is one.
    const missing = (Object.keys(DUE_HOUR) as MealType[]).filter(
      (moment) =>
        returning &&
        hour >= (DUE_HOUR[moment] ?? 24) &&
        !summary.meals.some((meal) => meal.mealType === moment) &&
        !summary.fasted.includes(moment) &&
        !(skipped ?? []).some((usually) => usually === moment)
    );

    for (const [moment, absent] of [
      ...summary.fasted.map((fasted) => [fasted, "fasted"] as const),
      ...missing.map((late) => [late, "missing"] as const),
    ]) {
      const group = all.find(
        (candidate) =>
          candidate.mealType === moment && candidate.meals.length === 0
      );

      if (group !== undefined) {
        group.absent = absent;
        continue;
      }

      const at = all.findIndex(
        (candidate) => MOMENT_ORDER[candidate.mealType] < MOMENT_ORDER[moment]
      );

      const made: Group = {
        absent,
        mealType: moment,
        meals: [],
        planned: [],
        totalKcal: 0,
        usual: [],
      };

      if (at === -1) {
        all.push(made);
      } else {
        all.splice(at, 0, made);
      }
    }

    return all;
  }, [summary, usual, hour, skipped, returning]);

  const adding = useRef(false);

  const addUsual = useCallback(
    (meal: Meal) =>
      repeatUsual(adding, meal, (title) =>
        t("home.today.repeatFailed", { title })
      ),
    [t]
  );

  const [openPlanned, setOpenPlanned] = useState<string | null>(null);
  const shopping = useShoppingStore((state) => state.items);
  const [refreshing, setRefreshing] = useState(false);
  const pendingCount = useAnalysisStore((state) => state.pendingCount);
  const dropped = useAnalysisStore((state) => state.dropped);

  const { flushQueue, countPending, forgetPending, dismissDropped } =
    useAnalysisStore(
      useShallow((state) => ({
        countPending: state.countPending,
        dismissDropped: state.dismissDropped,
        flushQueue: state.flushQueue,
        forgetPending: state.forgetPending,
      }))
    );

  // The day itself is read by the focus effect below, which also runs on mount.
  useEffect(() => {
    void useMeStore.getState().load();
    void useHistoryStore.getState().load();
    void useShoppingStore.getState().load();
    // Anything logged while offline goes out now, and the day is refreshed if
    // something actually landed. The count is read first, so a queue nobody
    // has flushed yet is still announced.
    void useAnalysisStore.getState().countPending();
    void flushAndReload();
  }, []);

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([
      useDayStore.getState().load(todayKey()),
      useHistoryStore.getState().load(),
      countPending(),
    ]);
    setRefreshing(false);
  };

  const readAt = useHealthSync(reloadAfterSync);

  // Where the meals start in the list, so "Mangé" on the card can bring them
  // up. The tabs inset the list by the status bar, and the compact bar covers what is below it.
  const mealsAt = useRef(0);

  const showMeals = useCallback(() => {
    list.current?.getScrollResponder()?.scrollTo({
      animated: true,
      y: Math.max(
        -insets.top,
        mealsAt.current - insets.top - BAR - theme.space.sm
      ),
    });
  }, [insets.top, theme]);

  const showTop = useCallback(() => {
    list.current
      ?.getScrollResponder()
      ?.scrollTo({ animated: true, y: -insets.top });
  }, [insets.top]);

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      const compact =
        event.nativeEvent.contentOffset.y + insets.top > TITLE_GONE;

      if (compact !== useCompact.getState()) {
        useCompact.setState(compact, true);
      }
    },
    [insets.top]
  );

  // Coming back from a meal screen, whichever way it was left: a moment moved
  // from snack to dinner has to move its section too, and a swipe back never
  // told anyone.
  useFocusEffect(reloadToday);

  // Meals logged today live in the summary only, never in the history. When the
  // app wakes up on another day, yesterday's would be in neither until both are read again.
  const loadedOn = useRef(todayKey());
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        return;
      }

      // A photo sent just before the app went to the background lost its stream
      // and waits in the queue, while the server often finished it: the replay
      // finds it by its request id and clears the waiting banner without a second analysis.
      void flushAndReload();
      const today = todayKey();

      if (today === loadedOn.current) {
        return;
      }

      loadedOn.current = today;
      void useDayStore.getState().load(today);
      void useHistoryStore.getState().load();
    });

    return () => subscription.remove();
  }, []);

  // Local reminders can only know what the app knew when it was last opened,
  // so they are rewritten whenever the day or the list changes.
  useEffect(() => {
    if (summary !== null) {
      void syncReminders(summary, shopping, todayKey());
    }
  }, [summary, shopping]);

  useEffect(() => {
    // No profile means the person signed in but never finished onboarding, and
    // every number on this screen would be a default rather than theirs.
    if (meStatus === "ready" && profile === null) {
      router.replace("/consent");
    }
  }, [meStatus, profile]);

  // The server's record decides, so a journal recovered on a new phone isn't asked
  // again, and anyone who set up the app before this screen existed is.
  useEffect(() => {
    if (meStatus !== "ready" || profile === null) {
      return;
    }

    if (consentVersion === CONSENT_VERSION) {
      void rememberHealthConsent().catch(() => null);
    } else {
      router.replace("/consent");
    }
  }, [meStatus, profile, consentVersion]);

  const renderDay = useCallback(
    ({ section }: { section: EarlierDay }) => (
      <Tap
        onPress={() =>
          router.push({
            params: { date: section.date },
            pathname: "/day/[date]",
          })
        }
        accessibilityLabel={
          objectives[section.date] === undefined
            ? t("home.today.day.label", {
                kcal: formatKcal(section.totalKcal),
                label: section.label,
              })
            : t("home.today.day.labelWithObjective", {
                kcal: formatKcal(section.totalKcal),
                label: section.label,
                objective: formatKcal(objectives[section.date]),
              })
        }
        accessibilityHint={t("home.today.day.hint")}
        style={{
          alignItems: "center",
          flexDirection: "row",
          gap: theme.space.sm,
          marginBottom: theme.space.xs,
          marginTop: 28,
          minHeight: 44,
          paddingLeft: 2 * theme.space.screen,
          paddingRight: theme.space.xl,
        }}
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={[theme.text.heading, { color: theme.color.ink, flex: 1 }]}
        >
          {section.label}
        </Text>
        <DayTotal
          total={section.totalKcal}
          objective={objectives[section.date]}
        />
        <Icon
          name="chevron"
          size={13}
          weight="bold"
          color={theme.color.inkTertiary}
        />
      </Tap>
    ),
    [theme, objectives, t]
  );

  const renderEarlierMeal = useCallback(
    ({ item, index }: { item: Meal; index: number }) => (
      <View
        style={{
          backgroundColor: theme.color.card,
          borderTopLeftRadius: index === 0 ? theme.radius.card : 0,
          borderTopRightRadius: index === 0 ? theme.radius.card : 0,
          marginHorizontal: theme.space.screen,
          overflow: "hidden",
        }}
      >
        <MealCard meal={item} onOpen={openMeal} />
      </View>
    ),
    [theme]
  );

  // A past day ends on a way to add to it, as the last row of its group.
  const renderDayEnd = useCallback(
    ({ section }: { section: EarlierDay }) => (
      <View
        style={{
          backgroundColor: theme.color.card,
          borderBottomLeftRadius: theme.radius.card,
          borderBottomRightRadius: theme.radius.card,
          marginHorizontal: theme.space.screen,
        }}
      >
        <View
          style={{
            backgroundColor: theme.color.line,
            height: StyleSheet.hairlineWidth,
            marginLeft: ROW_INSET,
          }}
        />
        <Tap
          onPress={() =>
            router.push({ params: { date: section.date }, pathname: "/camera" })
          }
          // French lowercases the day inside the sentence; English keeps its capitals.
          accessibilityLabel={t("home.today.day.add", {
            day:
              i18n.language === "fr"
                ? section.label.toLowerCase()
                : section.label,
          })}
          style={{
            alignItems: "center",
            flexDirection: "row",
            gap: 12,
            minHeight: 56,
            paddingLeft: theme.space.lg,
          }}
        >
          <View
            style={{
              alignItems: "center",
              height: 32,
              justifyContent: "center",
              width: 44,
            }}
          >
            <Icon
              name="plus"
              size={17}
              weight="bold"
              color={theme.color.accentText}
            />
          </View>
          <Text style={[theme.text.body, { color: theme.color.accentText }]}>
            {t("home.today.day.addToDay")}
          </Text>
        </Tap>
      </View>
    ),
    [theme, t, i18n.language]
  );

  const line = {
    backgroundColor: theme.color.line,
    height: StyleSheet.hairlineWidth,
    marginLeft: ROW_INSET,
  };

  // One list from the first frame: the tab bar minimises on the scroll view it found first.
  const header =
    summary === null ? (
      todayFallback(status, trouble)
    ) : (
      <View style={{ paddingTop: theme.space.sm }}>
        <TodayTitle />

        {status === "error" && <StaleBanner trouble={trouble} />}
        <PendingBanner
          count={pendingCount}
          onSend={() => {
            void flushQueue().then(reloadIfSent);
          }}
          onForget={() => {
            void forgetPending();
          }}
        />
        <DroppedBanner dropped={dropped} onDismiss={dismissDropped} />

        <View style={{ marginTop: theme.space.md }}>
          <CalorieRing
            summary={summary}
            readAt={readAt}
            now={now}
            onMeals={showMeals}
            onHunger={answerHunger}
          />
        </View>

        {/*
          Late enough for the evening to be a question, with room left to
          answer it and nothing decided: one row, and only then.
        */}
        {eveningOpen(summary, hour) && <EveningOffer summary={summary} />}

        <View
          onLayout={(event) => {
            mealsAt.current = event.nativeEvent.layout.y;
          }}
        />
        {moments.length === 0 ? (
          <EmptyJournal />
        ) : (
          // One grouped section per moment of the day, in the order it was eaten:
          // a breakfast logged at noon goes back where it belongs.
          moments.map((group, index) => {
            const rows = [
              ...group.planned.map((meal) => (
                <PlannedCard
                  key={meal.id}
                  meal={meal}
                  onPress={() => setOpenPlanned(meal.id)}
                />
              )),
              ...group.usual.map((meal) => (
                <PlannedCard
                  key={`usual-${meal.id}`}
                  meal={meal}
                  usual
                  onPress={() => {
                    void addUsual(meal);
                  }}
                />
              )),
              ...(group.absent === null
                ? []
                : [
                    <AbsentMoment
                      key="absent"
                      moment={group.mealType}
                      fasted={group.absent === "fasted"}
                      onFasted={setFasted}
                    />,
                  ]),
              ...group.meals.map((meal) => {
                order += 1;

                return (
                  <Animated.View
                    key={meal.id}
                    entering={arrived ? POP_IN : arrive(order * STAGGER_MS)}
                    exiting={FADE_OUT}
                    layout={REFLOW}
                  >
                    <MealCard meal={meal} moment={false} onOpen={openMeal} />
                  </Animated.View>
                );
              }),
            ];

            return (
              <View
                key={`${group.mealType}-${index}`}
                style={{ marginTop: index === 0 ? 28 : 22 }}
              >
                <View
                  style={{
                    alignItems: "baseline",
                    flexDirection: "row",
                    justifyContent: "space-between",
                    paddingBottom: 6,
                    paddingHorizontal: 2 * theme.space.screen,
                  }}
                >
                  <Eyebrow>{formatMealType(group.mealType)}</Eyebrow>
                  {group.meals.length > 0 && (
                    <AnimatedNumber
                      value={group.totalKcal}
                      format={formatCalories}
                      style={[
                        theme.text.caption,
                        { color: theme.color.inkSecondary },
                      ]}
                    />
                  )}
                </View>
                <View
                  style={{
                    backgroundColor: theme.color.card,
                    borderRadius: theme.radius.card,
                    marginHorizontal: theme.space.screen,
                    overflow: "hidden",
                  }}
                >
                  {rows.map((row, at) => (
                    <Fragment key={row.key}>
                      {at > 0 && <View style={line} />}
                      {row}
                    </Fragment>
                  ))}
                </View>
              </View>
            );
          })
        )}

        {/* A counter that talks every day is noise; it matters at the end. */}
        <QuotaLink quota={lowQuota(tier, analyses)} />

        {summary.meals.length > 0 && <RemindersOffer />}

        {summary.adjustment !== null && (
          <BudgetNotice
            adjustment={summary.adjustment}
            onSeen={seenAdjustment}
            onUndo={undoAdjustment}
          />
        )}
      </View>
    );

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      {/* The journal has no bottom: the days before simply keep coming. */}
      <SectionList
        ref={list}
        contentInsetAdjustmentBehavior="automatic"
        scrollEnabled={summary !== null}
        sections={summary === null ? NO_DAYS : earlier}
        keyExtractor={(meal) => meal.id}
        renderItem={renderEarlierMeal}
        renderSectionHeader={renderDay}
        renderSectionFooter={renderDayEnd}
        ItemSeparatorComponent={EarlierSeparator}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={header}
        ListFooterComponent={journalFooter(
          theme,
          loadingMore,
          summary !== null && nextBefore === null && earlier.length > 0,
          t("home.today.end")
        )}
        contentContainerStyle={{ paddingBottom: theme.space.xl }}
        onScroll={onScroll}
        scrollEventThrottle={32}
        onEndReached={() => {
          void loadMore();
        }}
        onEndReachedThreshold={1}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              void refresh();
            }}
            tintColor={theme.color.accent}
          />
        }
      />

      {summary !== null && (
        <CompactBar
          remaining={summary.remainingKcal}
          ratio={
            summary.budgetKcal > 0
              ? Math.min(1, summary.consumedKcal / summary.budgetKcal)
              : 0
          }
          onTop={showTop}
        />
      )}

      <PlannedSheet
        meal={summary?.planned.find((meal) => meal.id === openPlanned) ?? null}
        onClose={() => setOpenPlanned(null)}
        onEaten={() => {
          const id = openPlanned;
          setOpenPlanned(null);

          if (id === null) {
            return;
          }

          void usePlannedStore.getState().eaten(id).then(reloadToday);
        }}
        onRemove={() => {
          const id = openPlanned;
          setOpenPlanned(null);

          if (id === null) {
            return;
          }

          void usePlannedStore.getState().remove(id).then(reloadToday);
        }}
      />
    </View>
  );
};

export default TodayScreen;
