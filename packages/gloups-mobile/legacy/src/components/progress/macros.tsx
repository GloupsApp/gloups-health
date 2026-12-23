import type { Progress } from "@gloups/contracts";
import { memo, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Line } from "react-native-svg";

import { AskCoach } from "@/components/ask-coach";
import { Segmented } from "@/components/segmented";
import { formatKcal } from "@/lib/format";
import { barHeights } from "@/store/progress";
import { useTheme } from "@/theme/use-theme";

const TARGET_HEIGHT = 60;

interface Targets {
  proteinTargetG: number;
  carbTargetG: number;
  fatTargetG: number;
  fiberTargetG: number;
}

/** The macros and the days one by one, under the week they belong to. */
const MacrosView = ({
  progress,
  targets,
}: {
  progress: Progress;
  targets: Targets;
}) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const [span, setSpan] = useState<7 | 30>(7);

  // Days before the install were never written: they are left out, and so is a span that would show them.
  const since = useMemo(
    () => progress.month.filter((day) => day.date >= progress.startedOn),
    [progress.month, progress.startedOn]
  );

  const days = useMemo(() => since.slice(-span), [since, span]);
  const logged = useMemo(() => days.filter((day) => day.logged), [days]);

  const target = useMemo(
    () =>
      Math.round(
        days.reduce((total, day) => total + day.budgetKcal, 0) / days.length
      ),
    [days]
  );

  // Nothing written since the install: no averages or bars to show.
  if (!since.some((day) => day.logged)) {
    return null;
  }

  const lines = [
    {
      colour: theme.color.protein,
      key: "proteinG" as const,
      label: t("home.progress.macros.protein"),
      target: targets.proteinTargetG,
    },
    {
      colour: theme.color.carb,
      key: "carbG" as const,
      label: t("home.progress.macros.carbs"),
      target: targets.carbTargetG,
    },
    {
      colour: theme.color.fat,
      key: "fatG" as const,
      label: t("home.progress.macros.fat"),
      target: targets.fatTargetG,
    },
    {
      colour: theme.color.fiber,
      key: "fiberG" as const,
      label: t("home.progress.macros.fiber"),
      target: targets.fiberTargetG,
    },
  ];

  return (
    <View
      style={{
        borderTopColor: theme.color.line,
        borderTopWidth: StyleSheet.hairlineWidth,
        gap: 14,
        marginLeft: theme.space.lg,
        paddingBottom: theme.space.lg,
        paddingRight: theme.space.lg,
        paddingTop: theme.space.md,
      }}
    >
      {since.length > 7 && (
        <Segmented
          options={([7, 30] as const).map((window) => ({
            accessibilityLabel: t("home.progress.macros.days", {
              n: Math.min(window, since.length),
            }),
            label: t("home.progress.macros.days", {
              n: Math.min(window, since.length),
            }),
            value: window,
          }))}
          value={span}
          onChange={setSpan}
          role="tab"
          compact
        />
      )}

      {lines.map((line) => {
        const average =
          logged.length === 0
            ? 0
            : logged.reduce((total, day) => total + day[line.key], 0) /
              logged.length;

        const share =
          line.target === 0 ? 0 : Math.min(1, average / line.target);

        return (
          <View key={line.key} style={{ gap: 5 }}>
            <View
              style={{
                alignItems: "baseline",
                flexDirection: "row",
                justifyContent: "space-between",
              }}
            >
              <Text
                style={{
                  ...theme.text.label,
                  color: theme.color.inkSecondary,
                }}
              >
                {line.label}
              </Text>
              <Text
                style={{
                  ...theme.font.bodyHeavy,
                  color: theme.color.ink,
                  fontSize: 16,
                }}
              >
                {`${Math.round(average)} / ${Math.round(line.target)}\u00A0g`}
              </Text>
            </View>
            <View
              style={{
                backgroundColor: theme.color.surface,
                borderRadius: 999,
                height: 6,
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  backgroundColor: line.colour,
                  height: "100%",
                  width: `${share * 100}%`,
                }}
              />
            </View>
          </View>
        );
      })}

      {/* Seven days are already drawn by the week above. */}
      {span === 30 && (
        <View style={{ gap: 6 }}>
          <View
            style={{
              alignItems: "baseline",
              flexDirection: "row",
              justifyContent: "space-between",
            }}
          >
            <Text
              style={{ ...theme.text.label, color: theme.color.inkSecondary }}
            >
              {t("home.progress.macros.daily")}
            </Text>
            <Text
              style={{ ...theme.text.label, color: theme.color.inkTertiary }}
            >
              {t("home.progress.macros.goal", { kcal: formatKcal(target) })}
            </Text>
          </View>
          <View
            style={{ height: TARGET_HEIGHT + 24, justifyContent: "flex-end" }}
          >
            <Svg
              width="100%"
              height={2}
              style={{
                bottom: TARGET_HEIGHT - 1,
                left: 0,
                position: "absolute",
                zIndex: 1,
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
            <View
              style={{ alignItems: "flex-end", flexDirection: "row", gap: 2 }}
            >
              {barHeights(days, TARGET_HEIGHT, target).map((height, index) => (
                <View
                  key={days[index].date}
                  style={{
                    backgroundColor: days[index].logged
                      ? theme.color.accent
                      : theme.color.track,
                    borderRadius: 3,
                    flex: 1,
                    height: Math.min(
                      TARGET_HEIGHT + 24,
                      Math.max(height, days[index].logged ? 3 : 8)
                    ),
                  }}
                />
              ))}
            </View>
          </View>
        </View>
      )}

      <AskCoach question={t("home.progress.macros.ask")} />
    </View>
  );
};

export const Macros = memo(MacrosView);
