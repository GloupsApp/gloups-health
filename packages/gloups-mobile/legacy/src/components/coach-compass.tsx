import { leverWeek, mondayOf } from "@gloups/contracts";
import type { Lever, LeverDay, Progress } from "@gloups/contracts";
import type { TFunction } from "i18next";
import { memo, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";

import { BottomSheet } from "@/components/bottom-sheet";
import { Eyebrow } from "@/components/eyebrow";
import { Icon } from "@/components/icon";
import { Tap } from "@/components/tap";
import { formatKg } from "@/lib/progress-format";
import { useTheme } from "@/theme/use-theme";

/** Below this, the weekend and the week are the same week. */
const WEEKEND_GAP_SHOWN = 100;

/** Monday first, as the challenge's week runs. */
const WEEK = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

const isWeekend = (date: string): boolean => {
  const weekday = new Date(`${date}T12:00:00.000Z`).getUTCDay();

  return weekday === 0 || weekday === 6;
};

const dotColour = (
  day: LeverDay,
  theme: ReturnType<typeof useTheme>
): string => {
  if (day === "kept") {
    return theme.color.accent;
  }

  return day === "missed" ? theme.color.line : "transparent";
};

/** Kept is filled with the tint, missed filled grey, a day still to come only outlined. */
const Dot = ({
  day,
  size,
  today,
}: {
  day: LeverDay;
  size: number;
  today: boolean;
}) => {
  const theme = useTheme();

  return (
    <View
      style={{
        backgroundColor: dotColour(day, theme),
        borderColor: theme.color.line,
        borderRadius: size / 2,
        borderWidth: day === "ahead" ? 1.5 : 0,
        height: size,
        outlineColor: theme.color.accent,
        outlineOffset: 2,
        outlineWidth: today ? 1.5 : 0,
        width: size,
      }}
    />
  );
};

const gapSum = (days: Progress["month"]): number => {
  let sum = 0;

  for (const day of days) {
    sum += day.consumedKcal - day.budgetKcal;
  }

  return sum;
};

// Four finished weeks: the weekend's gap to the daily objective against the week's.
const weekendGapOf = (progress: Progress, t: TFunction): string | null => {
  const counted = progress.month
    .slice(-29, -1)
    .filter((day) => day.logged && day.complete);

  const weekend = counted.filter((day) => isWeekend(day.date));
  const weekdays = counted.filter((day) => !isWeekend(day.date));

  if (weekend.length < 2 || weekdays.length < 4) {
    return null;
  }

  const over = gapSum(weekend);
  const under = gapSum(weekdays);
  const gap = Math.round(over / weekend.length - under / weekdays.length);

  if (Math.abs(gap) < WEEKEND_GAP_SHOWN) {
    return null;
  }

  return t("home.compass.weekendGap", {
    gap: `${gap > 0 ? "+" : "−"}${Math.abs(gap)}`,
  });
};

const factsOf = (progress: Progress | null, today: string, t: TFunction) => {
  if (progress === null) {
    return null;
  }

  const tiles: { value: string; label: string }[] = [];

  if (progress.trend !== null) {
    tiles.push({
      label: t("home.compass.perWeek"),
      value: `${formatKg(progress.trend.ratePerWeekKg, true)}\u00A0kg`,
    });
  }

  // A day-old account has no fortnight to count yet.
  if (Date.parse(today) - Date.parse(progress.startedOn) >= 2 * 86_400_000) {
    tiles.push({
      label: t("home.compass.daysLogged", {
        count: progress.consistency.logged,
      }),
      value: t("home.compass.consistency", {
        logged: progress.consistency.logged,
        of: progress.consistency.of,
      }),
    });
  }

  return { tiles, weekendGap: weekendGapOf(progress, t) };
};

const tallyWeek = (week: LeverDay[] | null) => {
  let kept = 0;
  let passed = 0;

  for (const day of week ?? []) {
    if (day === "kept") {
      kept += 1;
    }

    if (day !== "ahead") {
      passed += 1;
    }
  }

  return { kept, passed };
};

/** A question ready to send, and the words on its button. */
interface Ask {
  label: string;
  text: string;
}

const askOf = (
  week: LeverDay[] | null,
  lever: Lever | null,
  t: TFunction
): Ask => {
  if (week !== null) {
    return {
      label: t("home.compass.ask.review.label"),
      text: t("home.compass.ask.review.text"),
    };
  }

  if (lever !== null) {
    return {
      label: t("home.compass.ask.keep.label"),
      text: t("home.compass.ask.keep.text", { title: lever.title }),
    };
  }

  return {
    label: t("home.compass.ask.pick.label"),
    text: t("home.compass.ask.pick.text"),
  };
};

/** The week is only drawn for the challenge it belongs to, so a drawn week always has its lever. */
const titleOf = (
  week: LeverDay[] | null,
  lever: Lever | null,
  t: TFunction
): string => {
  if (week === null || lever === null) {
    return t("home.compass.none");
  }

  return lever.title;
};

const CoachCompassCard = ({
  progress,
  lever,
  today,
  onAsk,
}: {
  progress: Progress | null;
  lever: Lever | null;
  today: string;
  onAsk: (text: string) => void;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);

  const facts = useMemo(
    () => factsOf(progress, today, t),
    [progress, today, t]
  );

  const week = useMemo(() => {
    if (lever === null || lever.weekOf !== mondayOf(today)) {
      return null;
    }

    return leverWeek(lever, progress?.month ?? [], today);
  }, [lever, progress, today]);

  if (facts === null && lever === null) {
    return null;
  }

  const { kept, passed } = tallyWeek(week);

  const todayIndex = Math.round(
    (Date.parse(today) - Date.parse(mondayOf(today))) / 86_400_000
  );

  const title = titleOf(week, lever, t);
  const ask = askOf(week, lever, t);

  const card = {
    backgroundColor: theme.color.card,
    borderRadius: theme.radius.tile,
  } as const;

  return (
    <>
      <Tap
        onPress={() => setOpen(true)}
        dim={false}
        accessibilityLabel={`${t("home.compass.label", { title })}${week === null ? "" : t("home.compass.keptLabel", { count: kept })}`}
        accessibilityHint={t("home.compass.hint")}
        style={{
          alignItems: "center",
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.card,
          flexDirection: "row",
          gap: 10,
          minHeight: 44,
          paddingLeft: theme.space.lg,
          paddingRight: 12,
          paddingVertical: 10,
        }}
      >
        <View style={{ flex: 1, gap: 2, minWidth: 0 }}>
          <Text
            style={[
              theme.text.caption,
              {
                color: theme.color.inkSecondary,
                fontSize: 12,
                textTransform: "uppercase",
              },
            ]}
          >
            {t("home.compass.title")}
          </Text>
          <Text
            numberOfLines={1}
            style={[
              theme.text.label,
              { ...theme.font.bodyHeavy, color: theme.color.ink },
            ]}
          >
            {title}
          </Text>
          {week !== null && (
            <View style={{ flexDirection: "row", gap: 4, marginTop: 4 }}>
              {week.map((day, index) => (
                <Dot key={index} day={day} size={9} today={false} />
              ))}
            </View>
          )}
        </View>
        <Icon
          name="chevron"
          size={13}
          weight="bold"
          color={theme.color.inkTertiary}
        />
      </Tap>

      <BottomSheet
        visible={open}
        onClose={() => setOpen(false)}
        background={theme.color.background}
        title={t("home.compass.title")}
      >
        <View style={{ gap: 2 }}>
          <Text
            style={[
              theme.text.bodyStrong,
              { color: theme.color.ink, fontSize: 20 },
            ]}
          >
            {title}
          </Text>
          {week !== null && passed > 0 && (
            <Text
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >
              {t("home.compass.keptSoFar", { count: kept, passed })}
            </Text>
          )}
        </View>

        {week !== null && (
          <View
            style={{
              backgroundColor: theme.color.card,
              borderRadius: theme.radius.card,
              flexDirection: "row",
              paddingHorizontal: 6,
              paddingVertical: 12,
            }}
          >
            {week.map((day, index) => (
              <View
                key={index}
                accessible
                accessibilityLabel={t(
                  index === todayIndex
                    ? "home.compass.dayLabelToday"
                    : "home.compass.dayLabel",
                  {
                    day: t(`home.dates.weekdays.${WEEK[index]}`),
                    state: t(`home.compass.state.${day}`),
                  }
                )}
                style={{ alignItems: "center", flex: 1, gap: 4 }}
              >
                <Dot day={day} size={22} today={index === todayIndex} />
                <Text
                  style={[
                    theme.text.caption,
                    {
                      fontSize: 11,
                      ...theme.font.bodyHeavy,
                      color: theme.color.inkSecondary,
                    },
                  ]}
                >
                  {t(`home.progress.week.letters.${WEEK[index]}`)}
                </Text>
              </View>
            ))}
          </View>
        )}

        {facts !== null &&
          (facts.tiles.length > 0 || facts.weekendGap !== null) && (
            <View style={{ gap: 6 }}>
              <Eyebrow style={{ marginHorizontal: theme.space.lg }}>
                {t("home.compass.recent")}
              </Eyebrow>
              <View style={{ flexDirection: "row", gap: 6 }}>
                {facts.tiles.map((tile) => (
                  <View
                    key={tile.label}
                    accessible
                    accessibilityLabel={`${tile.value} ${tile.label}`}
                    style={[
                      card,
                      { flex: 1, paddingHorizontal: 12, paddingVertical: 9 },
                    ]}
                  >
                    <Text
                      style={[
                        theme.text.label,
                        { ...theme.font.bodyHeavy, color: theme.color.ink },
                      ]}
                    >
                      {tile.value}
                    </Text>
                    <Text
                      style={[
                        theme.text.caption,
                        { color: theme.color.inkSecondary, fontSize: 12 },
                      ]}
                    >
                      {tile.label}
                    </Text>
                  </View>
                ))}
              </View>
              {facts.weekendGap !== null && (
                <View
                  accessible
                  accessibilityLabel={t("home.compass.weekendLabel", {
                    gap: facts.weekendGap,
                  })}
                  style={[
                    card,
                    {
                      alignItems: "baseline",
                      flexDirection: "row",
                      justifyContent: "space-between",
                      paddingHorizontal: 12,
                      paddingVertical: 9,
                    },
                  ]}
                >
                  <Text
                    style={[
                      theme.text.caption,
                      { color: theme.color.inkSecondary },
                    ]}
                  >
                    {t("home.compass.weekend")}
                  </Text>
                  <Text
                    style={[
                      theme.text.label,
                      { ...theme.font.bodyHeavy, color: theme.color.ink },
                    ]}
                  >
                    {facts.weekendGap}
                  </Text>
                </View>
              )}
            </View>
          )}

        <View
          style={{
            backgroundColor: theme.color.card,
            borderRadius: theme.radius.card,
            overflow: "hidden",
          }}
        >
          {[
            ask,
            {
              label: t("home.compass.ask.onTrack.label"),
              text: t("home.compass.ask.onTrack.text"),
            },
          ].map((action, index) => (
            <Tap
              key={action.label}
              dim={false}
              onPress={() => {
                setOpen(false);
                onAsk(action.text);
              }}
              style={{
                borderTopColor: theme.color.line,
                borderTopWidth: index === 0 ? 0 : StyleSheet.hairlineWidth,
                justifyContent: "center",
                marginLeft: theme.space.lg,
                minHeight: 46,
                paddingRight: theme.space.lg,
              }}
            >
              <Text
                style={[theme.text.body, { color: theme.color.accentText }]}
              >
                {action.label}
              </Text>
            </Tap>
          ))}
        </View>
      </BottomSheet>
    </>
  );
};

/**
 * The one thing pinned above the coach's thread: this week's challenge and the
 * days it was kept. A tap opens the week day by day, the figures behind it
 * and two questions ready to send.
 */
export const CoachCompass = memo(CoachCompassCard);
