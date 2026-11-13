import {
  daySummarySchema,
  groupByMoment,
  type DaySummary,
  type MealType,
  type MomentGroup,
  parse,
} from "@gloups/contracts";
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
import { AbsentMoment, DUE_HOUR } from "@/components/AbsentMoment";
import { Button } from "@/components/Button";
import { Eyebrow } from "@/components/Eyebrow";
import { Glass } from "@/components/Glass";
import { Icon } from "@/components/Icon";
import { MealCard, ROW_INSET } from "@/components/MealCard";
import { SheetHeader } from "@/components/SheetHeader";
import { Tap } from "@/components/Tap";
import { dateFormat } from "@/i18n/format";
import { formatCalories, formatKcal, formatMealType } from "@/lib/format";
import { MACROS } from "@/lib/macros";
import { todayKey, troubleOf, type Trouble } from "@/store/day";
import { useHistoryStore } from "@/store/history";
import { useMeStore } from "@/store/me";
import { useTheme } from "@/theme/useTheme";

const DAY_TITLE = { weekday: "long", day: "numeric", month: "long" } as const;
const DAY_TITLE_YEAR = {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
} as const;

const MOMENT_ORDER: Record<MealType, number> = {
  breakfast: 0,
  lunch: 1,
  snack: 2,
  dinner: 3,
};
const MAIN_MOMENTS = Object.keys(DUE_HOUR) as MealType[];

const openMeal = (id: string) =>
  router.push({ pathname: "/meal/[id]", params: { id } });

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

/** Any day before today, read as the journal reads today: by moment, dinner on top. */
export default function DayScreen() {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { date } = useLocalSearchParams<{ date: string }>();
  const today = todayKey();
  // Only a day already lived: today is the Today tab, and the future is not a day yet.
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && date < today;
  const skipped = useMeStore((state) => state.profile?.skippedMoments);
  const [read, setRead] = useState<Read>({
    date,
    summary: null,
    status: "loading",
    trouble: null,
  });
  const [refreshing, setRefreshing] = useState(false);
  const latest = useRef(0);
  const shown = useRef<{ date: string; raw: string } | null>(null);

  const load = useCallback(async () => {
    if (!valid) return;
    const mine = ++latest.current;
    try {
      const raw = await apiText(`/days/${date}`);
      if (mine !== latest.current) return;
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
      setRead({ date, summary, status: "ready", trouble: null });
      // A meal added or removed from here also changes that day in the journal on Today.
      if (before !== null && before.date === date)
        void useHistoryStore.getState().load();
    } catch (error) {
      if (mine !== latest.current) return;
      setRead((current) => ({
        date,
        summary: current.date === date ? current.summary : null,
        status: "error",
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
    if (summary === null) return [];
    const all: Moment[] = groupByMoment(summary.meals).map((group) => ({
      ...group,
      absent: null,
    }));
    // A main moment with nothing in it keeps its place in the day, under the ones after it.
    for (const moment of MAIN_MOMENTS) {
      if (all.some((group) => group.mealType === moment)) continue;
      const fasted = summary.fasted.includes(moment);
      if (!fasted && (skipped ?? []).some((usually) => usually === moment))
        continue;
      const made: Moment = {
        mealType: moment,
        meals: [],
        totalKcal: 0,
        absent: fasted ? "fasted" : "missing",
      };
      const at = all.findIndex(
        (group) => MOMENT_ORDER[group.mealType] < MOMENT_ORDER[moment]
      );
      if (at === -1) all.push(made);
      else all.splice(at, 0, made);
    }
    return all;
  }, [summary, skipped]);

  if (!valid) return <Redirect href="/" />;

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

  const over = summary !== null && summary.remainingKcal < 0;
  // The day's bar is cut by what each macro brought, against the objective or what was eaten past it.
  const scale =
    summary === null ? 0 : Math.max(summary.budgetKcal, summary.consumedKcal);
  const line = {
    marginLeft: ROW_INSET,
    height: StyleSheet.hairlineWidth,
    backgroundColor: theme.color.line,
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.color.background }}>
      <SheetHeader
        onClose={() => router.back()}
        right={
          <Glass
            interactive
            fallback={theme.color.surface}
            style={{
              height: 44,
              borderRadius: 22,
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: theme.space.xs,
            }}
          >
            <Tap
              onPress={() => router.setParams({ date: previous })}
              accessibilityLabel={t("details.day.previous")}
              style={{
                width: 40,
                height: 44,
                alignItems: "center",
                justifyContent: "center",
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
                  minHeight: 44,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 2,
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
                  width: 40,
                  height: 44,
                  alignItems: "center",
                  justifyContent: "center",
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

      {summary === null && current?.status === "error" ? (
        <View
          style={{
            flex: 1,
            alignItems: "center",
            justifyContent: "center",
            padding: 30,
            gap: 16,
          }}
        >
          <Text
            accessibilityRole="alert"
            style={[
              theme.text.bodyStrong,
              { textAlign: "center", color: theme.color.inkSecondary },
            ]}
          >
            {current.trouble === "network"
              ? t("details.day.offline")
              : t("details.day.failed")}
          </Text>
          <Button
            label={t("common.retry")}
            variant="secondary"
            onPress={() => void load()}
          />
        </View>
      ) : summary === null ? (
        <View
          accessibilityLabel={t("details.day.loading")}
          style={{
            paddingHorizontal: theme.space.screen,
            paddingTop: theme.space.md,
          }}
        >
          <View
            style={{
              height: 76,
              borderRadius: theme.radius.card,
              backgroundColor: theme.color.card,
            }}
          />
          <View
            style={{
              marginTop: 28,
              marginHorizontal: theme.space.screen,
              width: 90,
              height: 12,
              borderRadius: 6,
              backgroundColor: theme.color.track,
            }}
          />
          <View
            style={{
              marginTop: theme.space.sm,
              height: 64,
              borderRadius: theme.radius.card,
              backgroundColor: theme.color.card,
            }}
          />
          <View
            style={{
              marginTop: 28,
              marginHorizontal: theme.space.screen,
              width: 90,
              height: 12,
              borderRadius: 6,
              backgroundColor: theme.color.track,
            }}
          />
          <View
            style={{
              marginTop: theme.space.sm,
              height: 64,
              borderRadius: theme.radius.card,
              backgroundColor: theme.color.card,
            }}
          />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{
            paddingTop: theme.space.md,
            paddingBottom: insets.bottom + 96,
          }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => void refresh()}
              tintColor={theme.color.accent}
            />
          }
        >
          <View
            accessible
            accessibilityLabel={
              over
                ? t("details.day.eatenLabelOver", {
                    eaten: formatKcal(summary.consumedKcal),
                    budget: formatKcal(summary.budgetKcal),
                    over: formatKcal(-summary.remainingKcal),
                  })
                : t("details.day.eatenLabel", {
                    eaten: formatKcal(summary.consumedKcal),
                    budget: formatKcal(summary.budgetKcal),
                  })
            }
            style={{
              marginHorizontal: theme.space.screen,
              backgroundColor: theme.color.card,
              borderRadius: theme.radius.card,
              padding: theme.space.lg,
              gap: theme.space.sm,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "baseline",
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
                    flexShrink: 1,
                    fontSize: 24,
                    lineHeight: 30,
                    color: theme.color.ink,
                  },
                ]}
              >
                {formatKcal(summary.consumedKcal)}
              </Text>
              <Text
                style={[
                  theme.text.body,
                  { flex: 1, color: theme.color.inkSecondary },
                ]}
              >
                {t("details.day.eaten")}
              </Text>
              <Text
                style={[
                  theme.text.caption,
                  { color: theme.color.inkSecondary },
                ]}
              >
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
                height: 8,
                borderRadius: 4,
                backgroundColor: theme.color.surface,
                flexDirection: "row",
                overflow: "hidden",
              }}
            >
              {MACROS.map((macro) =>
                macro.kcalPerG === null || scale === 0 ? null : (
                  <View
                    key={macro.key}
                    style={{
                      width: `${Math.min(100, ((summary[macro.key].consumedG * macro.kcalPerG) / scale) * 100)}%`,
                      backgroundColor: theme.color[macro.key],
                    }}
                  />
                )
              )}
            </View>
          </View>
          {current?.status === "error" && (
            <Text
              style={[
                theme.text.caption,
                {
                  marginTop: theme.space.sm,
                  paddingHorizontal: 2 * theme.space.screen,
                  color: theme.color.inkSecondary,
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
                  paddingHorizontal: 2 * theme.space.screen,
                  paddingBottom: 6,
                  flexDirection: "row",
                  alignItems: "baseline",
                  justifyContent: "space-between",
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
                  marginHorizontal: theme.space.screen,
                  borderRadius: theme.radius.card,
                  overflow: "hidden",
                  backgroundColor: theme.color.card,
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
          position: "absolute",
          left: 0,
          right: 0,
          bottom: insets.bottom + theme.space.lg,
          alignItems: "center",
        }}
      >
        <Tap
          haptic
          onPress={() => router.push({ pathname: "/camera", params: { date } })}
          accessibilityLabel={t("details.day.addLabel", { day: titled })}
        >
          <Glass
            interactive
            fallback={theme.color.card}
            style={{
              minHeight: 48,
              borderRadius: 24,
              flexDirection: "row",
              alignItems: "center",
              gap: theme.space.sm,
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
}
