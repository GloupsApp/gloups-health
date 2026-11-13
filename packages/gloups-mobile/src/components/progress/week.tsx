import { RECAP_MIN_DAYS } from "@gloups/contracts";
import type { MealType, Progress, WeekRecap } from "@gloups/contracts";
import type { TFunction } from "i18next";
import { memo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import Svg, { Line, Path } from "react-native-svg";

import { Tap } from "@/components/tap";
import { formatKcal } from "@/lib/format";
import { formatKg, formatShortDay } from "@/lib/progress-format";
import { useTheme } from "@/theme/use-theme";

/** Monday first, as the week is drawn. */
const WEEK = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

const BARS_HEIGHT = 72;

const STRENGTH = {
  all_logged: "allLogged",
  better_trend: "betterTrend",
  on_target: "onTarget",
  protein_best: "proteinBest",
} as const satisfies Record<NonNullable<WeekRecap["strength"]>, string>;

const suggestion = (recap: WeekRecap, t: TFunction): string | null => {
  switch (recap.suggestion) {
    case "hunger_snack": {
      return t("home.progress.week.suggestion.hungerSnack");
    }

    case "hunger_protein": {
      return t("home.progress.week.suggestion.hungerProtein");
    }

    case "hunger": {
      return t("home.progress.week.suggestion.hunger");
    }

    case "gaps": {
      return t("home.progress.week.suggestion.gaps");
    }

    case "over_budget": {
      const moment: MealType = recap.suggestionMoment ?? "dinner";

      return t("home.progress.week.suggestion.overBudget", {
        moment: t(`home.progress.week.moment.${moment}`),
      });
    }

    default: {
      return null;
    }
  }
};

const Recap = ({
  recap,
  onBack,
}: {
  recap: WeekRecap;
  onBack: (() => void) | null;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const thin = recap.completeDays < RECAP_MIN_DAYS;
  const tip = suggestion(recap, t);

  const previous = recap.previous.filter(
    (value): value is number => value !== null
  );

  const line = (label: string, text: string) => (
    <Text style={{ ...theme.text.body, color: theme.color.ink }}>
      <Text style={{ ...theme.font.bodyHeavy }}>
        {t("home.progress.week.recap.labelled", { label })}
      </Text>
      {text}
    </Text>
  );

  return (
    <View
      style={{
        gap: theme.space.sm,
        paddingBottom: theme.space.lg,
        paddingHorizontal: theme.space.lg,
        paddingTop: theme.space.xs,
      }}
    >
      <View
        style={{
          alignItems: "baseline",
          flexDirection: "row",
          justifyContent: "space-between",
        }}
      >
        <Text style={{ ...theme.text.label, color: theme.color.inkSecondary }}>
          {t("home.progress.week.recap.weekOf", {
            date: formatShortDay(recap.weekOf),
          })}
        </Text>
        <Text style={{ ...theme.text.label, color: theme.color.inkTertiary }}>
          {t("home.progress.week.recap.loggedOf", { count: recap.loggedDays })}
        </Text>
      </View>

      {thin ? (
        <Text style={{ ...theme.text.body, color: theme.color.inkOnSurface }}>
          {t("home.progress.week.recap.thin")}
        </Text>
      ) : (
        <>
          {recap.trendDeltaKg !== null && (
            <Text
              style={{
                ...theme.font.displayHeavy,
                color: theme.color.ink,
                fontSize: 24,
                lineHeight: 30,
              }}
            >
              {t("home.progress.week.recap.delta", {
                kg: formatKg(recap.trendDeltaKg, true),
              })}
            </Text>
          )}
          <Text style={{ ...theme.text.body, color: theme.color.inkOnSurface }}>
            {`${t("home.progress.week.recap.average", { budget: formatKcal(recap.budgetKcal), kcal: formatKcal(recap.averageKcal) })}${
              recap.hungryEvenings === 0
                ? ""
                : ` ${t("home.progress.week.recap.hungry", { count: recap.hungryEvenings })}`
            }`}
          </Text>
          {recap.strength !== null &&
            line(
              t("home.progress.week.recap.strengthLabel"),
              t(`home.progress.week.strength.${STRENGTH[recap.strength]}`)
            )}
          {tip !== null && line(t("home.progress.week.recap.tryLabel"), tip)}
        </>
      )}

      {previous.length > 0 && (
        <Text
          style={{
            ...theme.text.body,
            color: theme.color.inkTertiary,
            fontSize: 15,
            lineHeight: 20,
          }}
        >
          {t("home.progress.week.recap.previous", {
            values: previous
              .map((value) => `${formatKg(value, true)}\u00A0kg`)
              .join(" · "),
          })}
        </Text>
      )}
      {onBack !== null && (
        <Tap
          onPress={onBack}
          style={{
            alignSelf: "flex-start",
            justifyContent: "center",
            minHeight: 44,
          }}
        >
          <Text style={[theme.text.label, { color: theme.color.accentText }]}>
            {t("home.progress.week.recap.current")}
          </Text>
        </Tap>
      )}
    </View>
  );
};

/**
 * The week in progress, and on Monday the one just gone, read once. The other
 * days the recap is one tap away. Drawn inside the group that opens it.
 */
const WeekView = ({ progress }: { progress: Progress }) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const { week, recap } = progress;
  // The month ends today; without a day in it, no day of the week has come yet.
  const today = progress.month.at(-1)?.date ?? "";
  const monday = week.days[0].date === today;
  const [showRecap, setShowRecap] = useState(monday);

  if (showRecap && recap !== null) {
    return (
      <Recap recap={recap} onBack={monday ? null : () => setShowRecap(false)} />
    );
  }

  const past = week.days.filter((day) => day.date <= today);
  const empty = past.every((day) => !day.logged);
  const logged = past.filter((day) => day.logged).length;

  const tallest =
    Math.max(week.budgetKcal, ...week.days.map((day) => day.consumedKcal)) || 1;

  const scale = BARS_HEIGHT / tallest;
  const moved = past.filter((day) => day.movedBonusKcal > 0);
  const earned = moved.reduce((total, day) => total + day.movedBonusKcal, 0);

  const spoken = past
    .map((day, index) =>
      day.logged
        ? t(
            day.consumedKcal > day.budgetKcal
              ? "home.progress.week.spokenOver"
              : "home.progress.week.spokenDay",
            {
              day: t(`home.dates.weekdays.${WEEK[index]}`),
              kcal: formatKcal(day.consumedKcal),
            }
          )
        : t("home.progress.week.spokenEmpty", {
            day: t(`home.dates.weekdays.${WEEK[index]}`),
          })
    )
    .join(", ");

  return (
    <View
      style={{
        gap: theme.space.md,
        paddingBottom: theme.space.lg,
        paddingHorizontal: theme.space.lg,
        paddingTop: theme.space.xs,
      }}
    >
      {week.averageKcal > 0 && (
        <Text
          style={[
            theme.text.body,
            { color: theme.color.inkSecondary, fontSize: 15, lineHeight: 21 },
          ]}
        >
          {t("home.progress.week.averageBefore")}{" "}
          <Text
            style={{ ...theme.font.bodyHeavy, color: theme.color.ink }}
          >{`${formatKcal(week.averageKcal)}\u00A0cal`}</Text>
          {t("home.progress.week.averageAfter", {
            budget: formatKcal(week.budgetKcal),
            count: logged,
            total: past.length,
          })}
        </Text>
      )}

      {empty ? (
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            theme.text.label,
            { ...theme.font.body, color: theme.color.inkSecondary },
          ]}
        >
          {t("home.progress.week.empty")}
        </Text>
      ) : (
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel={t("home.progress.week.chartLabel", {
            budget: formatKcal(week.budgetKcal),
            days: spoken,
          })}
          style={{ gap: 6 }}
        >
          <View style={{ height: BARS_HEIGHT }}>
            <View
              style={{ alignItems: "flex-end", flex: 1, flexDirection: "row" }}
            >
              {week.days.map((day) => {
                const ahead = day.date > today;

                return (
                  <View
                    key={day.date}
                    style={{ alignItems: "center", flex: 1 }}
                  >
                    <View
                      style={
                        ahead
                          ? {
                              borderColor: theme.color.line,
                              borderRadius: 2,
                              borderStyle: "dashed",
                              borderWidth: 1,
                              height: 6,
                              width: 14,
                            }
                          : {
                              backgroundColor: day.logged
                                ? theme.color.accent
                                : theme.color.track,
                              borderBottomLeftRadius: 2,
                              borderBottomRightRadius: 2,
                              borderTopLeftRadius: 4,
                              borderTopRightRadius: 4,
                              height: day.logged
                                ? Math.max(4, day.consumedKcal * scale)
                                : 6,
                              width: 14,
                            }
                      }
                    />
                  </View>
                );
              })}
            </View>
            {/* The objective rule sits over the bars; iOS draws no dashed border on a single side, so the dash is an SVG line. */}
            <Svg
              width="100%"
              height={2}
              style={{
                bottom: week.budgetKcal * scale - 1,
                left: 0,
                position: "absolute",
              }}
            >
              <Line
                x1="0"
                x2="100%"
                y1={1}
                y2={1}
                stroke={theme.color.inkSecondary}
                strokeWidth={1.5}
                strokeDasharray="4 4"
              />
            </Svg>
          </View>
          <View style={{ flexDirection: "row" }}>
            {week.days.map((day, index) => (
              <Text
                key={day.date}
                style={{
                  flex: 1,
                  textAlign: "center",
                  ...theme.font.bodyHeavy,
                  color:
                    day.date === today
                      ? theme.color.accentText
                      : theme.color.inkSecondary,
                  fontSize: 13,
                  lineHeight: 16,
                  // Today is marked by more than its colour.
                  textDecorationLine: day.date === today ? "underline" : "none",
                }}
              >
                {t(`home.progress.week.letters.${WEEK[index]}`)}
              </Text>
            ))}
          </View>
        </View>
      )}

      {earned > 0 && (
        <View
          style={{
            alignItems: "center",
            backgroundColor: theme.color.positiveSoft,
            borderRadius: 16,
            flexDirection: "row",
            gap: 10,
            padding: 12,
          }}
        >
          <View
            style={{
              alignItems: "center",
              backgroundColor: theme.color.positive,
              borderRadius: 999,
              height: 28,
              justifyContent: "center",
              width: 28,
            }}
          >
            <Svg
              width={14}
              height={14}
              viewBox="0 0 24 24"
              fill={theme.color.onPrimary}
            >
              <Path d="M13 3 5 14h6l-1 7 8-11h-6z" />
            </Svg>
          </View>
          <View style={{ flex: 1, gap: 1 }}>
            <Text
              style={{
                ...theme.font.bodyHeavy,
                color: theme.color.positiveText,
                fontSize: 15,
              }}
            >
              {t("home.progress.week.earned", { kcal: formatKcal(earned) })}
            </Text>
            <Text
              style={{
                ...theme.font.bodyBold,
                color: theme.color.positiveText,
                fontSize: 14,
              }}
            >
              {t("home.progress.week.movedDays", { count: moved.length })}
            </Text>
          </View>
        </View>
      )}

      {recap !== null && (
        <Tap
          onPress={() => setShowRecap(true)}
          style={{
            alignSelf: "flex-start",
            justifyContent: "center",
            minHeight: 44,
          }}
        >
          <Text style={[theme.text.label, { color: theme.color.accentText }]}>
            {t("home.progress.week.recapLink")}
          </Text>
        </Tap>
      )}
    </View>
  );
};

export const Week = memo(WeekView);
