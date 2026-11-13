import type { Progress } from "@gloups/contracts";
import { memo, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Line } from "react-native-svg";

import { AskCoach } from "@/components/ask-coach";
import { formatKcal } from "@/lib/format";
import { barHeights } from "@/store/progress";
import { useTheme } from "@/theme/use-theme";

import { Segmented } from "./segmented";

const TARGET_HEIGHT = 60;

interface Targets {
  proteinTargetG: number;
  carbTargetG: number;
  fatTargetG: number;
  fiberTargetG: number;
}

/** The macros and the days one by one, under the week they belong to. */
export const Macros = memo(
  ({ progress, targets }: { progress: Progress; targets: Targets }) => {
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
    if (!since.some((day) => day.logged)) return null;

    const lines = [
      {
        key: "proteinG" as const,
        colour: theme.color.protein,
        label: t("home.progress.macros.protein"),
        target: targets.proteinTargetG,
      },
      {
        key: "carbG" as const,
        colour: theme.color.carb,
        label: t("home.progress.macros.carbs"),
        target: targets.carbTargetG,
      },
      {
        key: "fatG" as const,
        colour: theme.color.fat,
        label: t("home.progress.macros.fat"),
        target: targets.fatTargetG,
      },
      {
        key: "fiberG" as const,
        colour: theme.color.fiber,
        label: t("home.progress.macros.fiber"),
        target: targets.fiberTargetG,
      },
    ];

    return (
      <View
        style={{
          marginLeft: theme.space.lg,
          paddingRight: theme.space.lg,
          paddingTop: theme.space.md,
          paddingBottom: theme.space.lg,
          gap: 14,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: theme.color.line,
        }}
      >
        {since.length > 7 && (
          <Segmented
            options={([7, 30] as const).map((window) => ({
              key: window,
              label: t("home.progress.macros.days", {
                n: Math.min(window, since.length),
              }),
              accessibilityLabel: t("home.progress.macros.days", {
                n: Math.min(window, since.length),
              }),
            }))}
            value={span}
            onChange={setSpan}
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
                  flexDirection: "row",
                  alignItems: "baseline",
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
                    fontSize: 16,
                    color: theme.color.ink,
                  }}
                >
                  {`${Math.round(average)} / ${Math.round(line.target)}\u00a0g`}
                </Text>
              </View>
              <View
                style={{
                  height: 6,
                  borderRadius: 999,
                  backgroundColor: theme.color.surface,
                  overflow: "hidden",
                }}
              >
                <View
                  style={{
                    width: `${share * 100}%`,
                    height: "100%",
                    backgroundColor: line.colour,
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
                flexDirection: "row",
                alignItems: "baseline",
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
                  position: "absolute",
                  left: 0,
                  bottom: TARGET_HEIGHT - 1,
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
                style={{ flexDirection: "row", alignItems: "flex-end", gap: 2 }}
              >
                {barHeights(days, TARGET_HEIGHT, target).map(
                  (height, index) => (
                    <View
                      key={days[index].date}
                      style={{
                        flex: 1,
                        height: Math.min(
                          TARGET_HEIGHT + 24,
                          Math.max(height, days[index].logged ? 3 : 8)
                        ),
                        borderRadius: 3,
                        backgroundColor: days[index].logged
                          ? theme.color.accent
                          : theme.color.track,
                      }}
                    />
                  )
                )}
              </View>
            </View>
          </View>
        )}

        <AskCoach question={t("home.progress.macros.ask")} />
      </View>
    );
  }
);
