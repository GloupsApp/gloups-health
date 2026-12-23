import { daySummarySchema, groupByMoment, parse } from "@gloups/contracts";
import type { DaySummary, MealType, MomentGroup } from "@gloups/contracts";
import {
  Redirect,
  router,
  useFocusEffect,
  useLocalSearchParams,
} from "expo-router";
import { Fragment, useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { apiText } from "@/api/client";
import { AbsentMoment, DUE_HOUR } from "@/components/absent-moment";
import { Button } from "@/components/button";
import { Eyebrow } from "@/components/eyebrow";
import { Glass } from "@/components/glass";
import { Icon } from "@/components/icon";
import { MealCard, ROW_INSET } from "@/components/meal-card";
import { SheetHeader } from "@/components/sheet-header";
import { Tap } from "@/components/tap";
import { dateFormat } from "@/i18n/format";
import { formatCalories, formatKcal, formatMealType } from "@/lib/format";
import { MACROS } from "@/lib/macros";
import { todayKey, troubleOf } from "@/store/day";
import type { Trouble } from "@/store/day";
import { useHistoryStore } from "@/store/history";
import { useMeStore } from "@/store/me";
import { useTheme } from "@/theme/use-theme";

const DAY_TITLE = { day: "numeric", month: "long", weekday: "long" } as const;

const DAY_TITLE_YEAR = {
  day: "numeric",
  month: "long",
  weekday: "long",
  year: "numeric",
} as const;

const MOMENT_ORDER: Record<MealType, number> = {
  breakfast: 0,
  dinner: 3,
  lunch: 1,
  snack: 2,
};

// SAFETY: DUE_HOUR is a record keyed by MealType, so each of its keys is a meal type.
const MAIN_MOMENTS = Object.keys(DUE_HOUR) as MealType[];

const openMeal = (id: string) =>
  router.push({ params: { id }, pathname: "/meal/[id]" });

type Moment = MomentGroup & { absent: "fasted" | "missing" | null };

/**
 * Its own read rather than the day store's: that one holds the day on the
 * Today tab, and a past day loaded into it would replace today there.
 */
interface Read {
  date: string;
  summary: DaySummary | null;
  status: "loading" | "ready" | "error";
  trouble: Trouble | null;
}

/** The day could not be read, and nothing of it was read before. */
const DayFailed = ({
  trouble,
  onRetry,
}: {
  trouble: Trouble | null;
  onRetry: () => void;
}) => {
  const { t } = useTranslation();
  const theme = useTheme();

  return (
    <View
      style={{
        alignItems: "center",
        flex: 1,
        gap: 16,
        justifyContent: "center",
        padding: 30,
      }}
    >
      <Text
        accessibilityRole="alert"
        style={[
          theme.text.bodyStrong,
          { color: theme.color.inkSecondary, textAlign: "center" },
        ]}
      >
        {trouble === "network"
          ? t("details.day.offline")
          : t("details.day.failed")}
      </Text>
      <Button label={t("common.retry")} variant="secondary" onPress={onRetry} />
    </View>
  );
};

/** The shape of a day while it loads. */
const DaySkeleton = () => {
  const { t } = useTranslation();
  const theme = useTheme();

  return (
    <View
      accessibilityLabel={t("details.day.loading")}
      style={{
        paddingHorizontal: theme.space.screen,
        paddingTop: theme.space.md,
      }}
    >
      <View
        style={{
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.card,
          height: 76,
        }}
      />
      <View
        style={{
          backgroundColor: theme.color.track,
          borderRadius: 6,
          height: 12,
          marginHorizontal: theme.space.screen,
          marginTop: 28,
          width: 90,
        }}
      />
      <View
        style={{
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.card,
          height: 64,
          marginTop: theme.space.sm,
        }}
      />
      <View
        style={{
          backgroundColor: theme.color.track,
          borderRadius: 6,
          height: 12,
          marginHorizontal: theme.space.screen,
          marginTop: 28,
          width: 90,
        }}
      />
      <View
        style={{
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.card,
          height: 64,
          marginTop: theme.space.sm,
        }}
      />
    </View>
  );
};

/** What the day added up to, against its objective, cut by macro. */
const DayTotals = ({ summary }: { summary: DaySummary }) => {
  const { t } = useTranslation();
  const theme = useTheme();
  const over = summary.remainingKcal < 0;

  // The day's bar is cut by what each macro brought, against the objective or what was eaten past it.
  const scale = Math.max(summary.budgetKcal, summary.consumedKcal);

  return (
    <View
      accessible
      accessibilityLabel={
        over
          ? t("details.day.eatenLabelOver", {
              budget: formatKcal(summary.budgetKcal),
              eaten: formatKcal(summary.consumedKcal),
              over: formatKcal(-summary.remainingKcal),
            })
          : t("details.day.eatenLabel", {
              budget: formatKcal(summary.budgetKcal),
              eaten: formatKcal(summary.consumedKcal),
            })
      }
      style={{
        backgroundColor: theme.color.card,
        borderRadius: theme.radius.card,
        gap: theme.space.sm,
        marginHorizontal: theme.space.screen,
        padding: theme.space.lg,
      }}
    >
      <View
        style={{
          alignItems: "baseline",
          flexDirection: "row",
          gap: theme.space.sm,
        }}
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={[
            theme.text.figure,
            {
              color: theme.color.ink,
              flexShrink: 1,
              fontSize: 24,
              lineHeight: 30,
            },
          ]}
        >
          {formatKcal(summary.consumedKcal)}
        </Text>
        <Text
          style={[
            theme.text.body,
            { color: theme.color.inkSecondary, flex: 1 },
          ]}
        >
          {t("details.day.eaten")}
        </Text>
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {over
            ? t("details.day.ofOver", {
                budget: formatKcal(summary.budgetKcal),
                over: formatKcal(-summary.remainingKcal),
              })
            : t("details.day.of", {
                budget: formatKcal(summary.budgetKcal),
              })}
        </Text>
      </View>
      <View
        style={{
          backgroundColor: theme.color.surface,
          borderRadius: 4,
          flexDirection: "row",
          height: 8,
          overflow: "hidden",
        }}
      >
        {MACROS.map((macro) =>
          macro.kcalPerG === null || scale === 0 ? null : (
            <View
              key={macro.key}
              style={{
                backgroundColor: theme.color[macro.key],
                width: `${Math.min(100, ((summary[macro.key].consumedG * macro.kcalPerG) / scale) * 100)}%`,
              }}
            />
          )
        )}
      </View>
    </View>
  );
};

/** Any day before today, read as the journal reads today: by moment, dinner on top. */
const DayScreen = () => {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { date } = useLocalSearchParams<{ date: string }>();
  const today = todayKey();
  // Only a day already lived: today is the Today tab, and the future is not a day yet.
  const valid = /^\d{4}-\d{2}-\d{2}$/u.test(date) && date < today;
  const skipped = useMeStore((state) => state.profile?.skippedMoments);

  const [read, setRead] = useState<Read>({
    date,
    status: "loading",
    summary: null,
    trouble: null,
  });

  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(0);
  const shown = useRef<{ date: string; raw: string } | null>(null);

  const load = useCallback(async () => {
    if (!valid) {
      return;
    }

    latest.current += 1;
    const mine = latest.current;

    try {
      const raw = await apiText(`/days/${date}`);

      if (mine !== latest.current) {
        return;
      }

      const before = shown.current;

      if (before !== null && before.date === date && before.raw === raw) {
        setRead((current) =>
          current.status === "ready"
            ? current
            : { ...current, status: "ready", trouble: null }
        );

        return;
      }

      const summary = parse(daySummarySchema, JSON.parse(raw));
      shown.current = { date, raw };
      setRead({ date, status: "ready", summary, trouble: null });

      // A meal added or removed from here also changes that day in the journal on Today.
      if (before !== null && before.date === date) {
        void useHistoryStore.getState().load();
      }
    } catch (error) {
      if (mine !== latest.current) {
        return;
      }

      setRead((current) => ({
        date,
        status: "error",
        summary: current.date === date ? current.summary : null,
        trouble: troubleOf(error),
      }));
    }
  }, [date, valid]);

  // On the way in, on every day switch, and back from a meal added or opened here.
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const refresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const current = read.date === date ? read : null;
  const summary = current?.summary ?? null;

  const moments = useMemo(() => {
    if (summary === null) {
      return [];
    }

    const all: Moment[] = groupByMoment(summary.meals).map((group) => ({
      ...group,
      absent: null,
    }));

    // A main moment with nothing in it keeps its place in the day, under the ones after it.
    for (const moment of MAIN_MOMENTS) {
      if (all.some((group) => group.mealType === moment)) {
        continue;
      }

      const fasted = summary.fasted.includes(moment);

      if (!fasted && (skipped ?? []).some((usually) => usually === moment)) {
        continue;
      }

      const made: Moment = {
        absent: fasted ? "fasted" : "missing",
        mealType: moment,
        meals: [],
        totalKcal: 0,
      };

      const at = all.findIndex(
        (group) => MOMENT_ORDER[group.mealType] < MOMENT_ORDER[moment]
      );

      if (at === -1) {
        all.push(made);
      } else {
        all.splice(at, 0, made);
      }
    }

    return all;
  }, [summary, skipped]);

  if (!valid) {
    return <Redirect href="/" />;
  }

  const shift = (days: number) => {
    const day = new Date(`${date}T12:00:00`);
    day.setDate(day.getDate() + days);

    return todayKey(day);
  };

  const previous = shift(-1);
  const next = shift(1);
  const shownDate = new Date(`${date}T12:00:00`);

  const titled = dateFormat(
    shownDate.getFullYear() === Number(today.slice(0, 4))
      ? DAY_TITLE
      : DAY_TITLE_YEAR
  ).format(shownDate);

  const title = titled.charAt(0).toUpperCase() + titled.slice(1);

  const daysAgo = Math.round(
    (new Date(`${today}T12:00:00`).getTime() - shownDate.getTime()) / 86_400_000
  );

  const line = {
    backgroundColor: theme.color.line,
    height: StyleSheet.hairlineWidth,
    marginLeft: ROW_INSET,
  };

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <SheetHeader
        onClose={() => router.back()}
        right={
          <Glass
            interactive
            fallback={theme.color.surface}
            style={{
              alignItems: "center",
              borderRadius: 22,
              flexDirection: "row",
              height: 44,
              paddingHorizontal: theme.space.xs,
            }}
          >
            <Tap
              onPress={() => router.setParams({ date: previous })}
              accessibilityLabel={t("details.day.previous")}
              style={{
                alignItems: "center",
                height: 44,
                justifyContent: "center",
                width: 40,
              }}
            >
              <Icon
                name="back"
                size={17}
                weight="bold"
                color={theme.color.ink}
              />
            </Tap>
            {next === today ? (
              // The day after yesterday is the Today tab, not a page of the journal.
              <Tap
                onPress={() => router.dismissTo("/")}
                accessibilityLabel={t("details.day.goToToday")}
                style={{
                  alignItems: "center",
                  flexDirection: "row",
                  gap: 2,
                  minHeight: 44,
                  paddingLeft: theme.space.xs,
                  paddingRight: theme.space.sm,
                }}
              >
                <Text
                  style={[theme.text.meta, { color: theme.color.accentText }]}
                >
                  {t("details.day.today")}
                </Text>
                <Icon
                  name="chevron"
                  size={13}
                  weight="bold"
                  color={theme.color.accentText}
                />
              </Tap>
            ) : (
              <Tap
                onPress={() => router.setParams({ date: next })}
                accessibilityLabel={t("details.day.next")}
                style={{
                  alignItems: "center",
                  height: 44,
                  justifyContent: "center",
                  width: 40,
                }}
              >
                <Icon
                  name="chevron"
                  size={17}
                  weight="bold"
                  color={theme.color.ink}
                />
              </Tap>
            )}
          </Glass>
        }
      />

      <View
        style={{
          paddingHorizontal: theme.space.screen,
          paddingTop: theme.space.sm,
        }}
      >
        <Text style={[theme.text.meta, { color: theme.color.inkSecondary }]}>
          {daysAgo === 1
            ? t("details.day.yesterday")
            : t("details.day.daysAgo", { days: daysAgo })}
        </Text>
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={[theme.text.title, { color: theme.color.ink }]}
        >
          {title}
        </Text>
      </View>

      {summary === null && current?.status === "error" && (
        <DayFailed
          trouble={current.trouble}
          onRetry={() => {
            void load();
          }}
        />
      )}
      {summary === null && current?.status !== "error" && <DaySkeleton />}
      {summary !== null && (
        <ScrollView
          contentContainerStyle={{
            paddingBottom: insets.bottom + 96,
            paddingTop: theme.space.md,
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                void refresh();
              }}
              tintColor={theme.color.accent}
            />
          }
        >
          <DayTotals summary={summary} />
          {current?.status === "error" && (
            <Text
              style={[
                theme.text.caption,
                {
                  color: theme.color.inkSecondary,
                  marginTop: theme.space.sm,
                  paddingHorizontal: 2 * theme.space.screen,
                },
              ]}
            >
              {current.trouble === "network"
                ? t("details.day.staleOffline")
                : t("details.day.staleFailed")}
            </Text>
          )}

          {moments.map((group, index) => (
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
                  <Text
                    style={[
                      theme.text.caption,
                      { color: theme.color.inkSecondary },
                    ]}
                  >
                    {formatCalories(group.totalKcal)}
                  </Text>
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
                {group.absent !== null && (
                  <AbsentMoment
                    moment={group.mealType}
                    fasted={group.absent === "fasted"}
                    date={date}
                  />
                )}
                {group.meals.map((meal, at) => (
                  <Fragment key={meal.id}>
                    {(at > 0 || group.absent !== null) && <View style={line} />}
                    <MealCard meal={meal} moment={false} onOpen={openMeal} />
                  </Fragment>
                ))}
              </View>
            </View>
          ))}
        </ScrollView>
      )}

      {/* Floating over the day, where the thumb is, rather than a bar that takes a row from it. */}
      <View
        pointerEvents="box-none"
        style={{
          alignItems: "center",
          bottom: insets.bottom + theme.space.lg,
          left: 0,
          position: "absolute",
          right: 0,
        }}
      >
        <Tap
          haptic
          onPress={() => router.push({ params: { date }, pathname: "/camera" })}
          accessibilityLabel={t("details.day.addLabel", { day: titled })}
        >
          <Glass
            interactive
            fallback={theme.color.card}
            style={{
              alignItems: "center",
              borderRadius: 24,
              flexDirection: "row",
              gap: theme.space.sm,
              minHeight: 48,
              paddingHorizontal: 20,
            }}
          >
            <Icon
              name="plus"
              size={17}
              weight="bold"
              color={theme.color.accentText}
            />
            <Text
              maxFontSizeMultiplier={1.3}
              style={[theme.text.button, { color: theme.color.accentText }]}
            >
              {t("details.day.add")}
            </Text>
          </Glass>
        </Tap>
      </View>
    </View>
  );
};

export default DayScreen;
