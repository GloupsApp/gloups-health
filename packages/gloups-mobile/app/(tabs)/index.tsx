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
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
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
  ZoomIn,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useShallow } from "zustand/react/shallow";

import { AbsentMoment, DUE_HOUR } from "@/components/absent-moment";
import { AnimatedNumber } from "@/components/animated-number";
import { BudgetNotice } from "@/components/budget-notice";
import { CalorieRing } from "@/components/calorie-ring";
import { DayTotal } from "@/components/day-total";
import { EmptyJournal } from "@/components/empty-journal";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { MealCard, ROW_INSET } from "@/components/meal-card";
import { PlannedCard } from "@/components/planned-card";
import { PlannedSheet } from "@/components/planned-sheet";
import { RemindersOffer } from "@/components/reminders-offer";
import { Tap } from "@/components/tap";
import { showToast } from "@/components/toast";
import {
  DroppedBanner,
  EveningOffer,
  PendingBanner,
  QuotaLink,
  StaleBanner,
  TodayTrouble,
} from "@/components/today/banners";
import {
  BAR,
  CompactBar,
  TITLE_GONE,
  TodaySkeleton,
  TodayTitle,
  useCompact,
} from "@/components/today/header";
import { useHealthSync } from "@/health/use-health-sync";
import { formatCalories, formatKcal, formatMealType } from "@/lib/format";
import { announceLogged } from "@/lib/logged";
import { useNow } from "@/lib/now";
import { syncReminders } from "@/notify/reminders";
import { CONSENT_VERSION, rememberHealthConsent } from "@/privacy/consent";
import { sendOrQueue, useAnalysisStore } from "@/store/analysis";
import { useDayStore, todayKey } from "@/store/day";
import type { Trouble } from "@/store/day";
import { useHistoryStore, groupByDay } from "@/store/history";
import type { DayGroup } from "@/store/history";
import { quotaLabel, useMeStore } from "@/store/me";
import type { Quota } from "@/store/me";
import { usePlannedStore } from "@/store/planned";
import { useShoppingStore } from "@/store/shopping";
import { arrive, STAGGER_MS } from "@/theme/motion";
import type { Theme } from "@/theme/tokens";
import { useTheme } from "@/theme/use-theme";

const MOMENT_ORDER: Record<MealType, number> = {
  breakfast: 0,
  dinner: 3,
  lunch: 1,
  snack: 2,
};

/** Days a breakfast has to come back on, among the recent ones, to be the usual one. */
const USUAL_DAYS = 3;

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

/** What the list shows while the day is first read: why it failed, or its shape. */
const todayFallback = (status: string, trouble: Trouble | null) =>
  status === "error" ? (
    <TodayTrouble trouble={trouble} onRetry={reloadToday} />
  ) : (
    <TodaySkeleton />
  );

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

  // The bar belongs to this screen: the next one to mount starts with the large title.
  useEffect(() => () => useCompact.setState(false, true), []);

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
