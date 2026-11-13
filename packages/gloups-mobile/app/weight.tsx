import type { Progress } from "@gloups/contracts";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "@/components/icon";
import { Trajectory } from "@/components/progress/trajectory";
import { SheetHeader } from "@/components/sheet-header";
import {
  formatArrival,
  formatDay,
  formatKg,
  formatTargetKg,
} from "@/lib/progress-format";
import { useProgressStore } from "@/store/progress";
import { useTheme } from "@/theme/use-theme";

const DAY_MS = 86_400_000;

/** A step passed this recently is still worth a line. */
const FRESH_MILESTONE_DAYS = 7;

const time = (iso: string) => Date.parse(`${iso}T12:00:00.000Z`);

type Target = NonNullable<Progress["target"]>;

/** The step passed in the last week, as a line, or nothing. */
const useFreshLine = (progress: Progress) => {
  const { t } = useTranslation();
  const fresh = progress.milestones.findLast((step) => step.reachedOn !== null);
  const today = progress.month.at(-1)?.date;

  if (
    fresh === undefined ||
    fresh.reachedOn === null ||
    today === undefined ||
    // Written as "not within the week", so a date that fails to parse hides the line.
    !(time(today) - time(fresh.reachedOn) <= FRESH_MILESTONE_DAYS * DAY_MS)
  ) {
    return null;
  }

  return t("details.weight.milestonePassed", {
    day: formatDay(fresh.reachedOn),
    kg: fresh.kg,
  });
};

/** The share of the road behind, the steps along it, the next step and a fresh one. */
const RoadPath = ({
  current,
  progress,
  smoothed,
  target,
}: {
  current: number;
  progress: Progress;
  smoothed: number;
  target: Target;
}) => {
  const { t } = useTranslation();
  const theme = useTheme();

  // Rounded as it is shown: a delta that reads 0,0 kg is no progress at all.
  const moved = Math.round((smoothed - target.startKg) * 10) / 10;

  const share = Math.min(
    1,
    Math.max(0, (target.startKg - smoothed) / (target.startKg - target.kg))
  );

  const next = progress.milestones.find((step) => step.reachedOn === null);

  const freshLine = useFreshLine(progress);

  return (
    <View
      style={{
        gap: 8,
        paddingBottom: 14,
        paddingHorizontal: 16,
        paddingTop: 12,
      }}
    >
      <View
        accessible
        accessibilityLabel={
          moved === 0
            ? t("details.weight.pathLabel", {
                start: formatTargetKg(target.startKg),
                target: formatTargetKg(target.kg),
              })
            : t("details.weight.pathLabelMoved", {
                moved: formatKg(moved, true),
                start: formatTargetKg(target.startKg),
                target: formatTargetKg(target.kg),
              })
        }
        style={{ gap: 8 }}
      >
        <View
          style={{
            alignItems: "baseline",
            flexDirection: "row",
            gap: 12,
            justifyContent: "space-between",
          }}
        >
          <Text style={[theme.text.meta, { color: theme.color.ink }]}>
            {t("details.weight.path")}
          </Text>
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {moved === 0
              ? t("details.weight.start", {
                  start: formatTargetKg(target.startKg),
                })
              : t("details.weight.moved", {
                  moved: formatKg(moved, true),
                  total: formatTargetKg(Math.abs(target.startKg - target.kg)),
                })}
          </Text>
        </View>
        <View
          style={{
            backgroundColor: theme.color.surface,
            borderRadius: 4,
            height: 8,
            overflow: "hidden",
          }}
        >
          {share > 0 && (
            <View
              style={{
                backgroundColor: theme.color.accent,
                borderRadius: 4,
                height: "100%",
                width: `${share * 100}%`,
              }}
            />
          )}
          {progress.milestones.map((step) => (
            <View
              key={step.kg}
              style={{
                backgroundColor: theme.color.card,
                bottom: 0,
                left: `${((target.startKg - step.kg) / (target.startKg - target.kg)) * 100}%`,
                position: "absolute",
                top: 0,
                width: 2,
              }}
            />
          ))}
        </View>
      </View>
      {next !== undefined && moved !== 0 && (
        <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
          {(
            target.kg < target.startKg ? current <= next.kg : current >= next.kg
          )
            ? t("details.weight.weighInPassed", { kg: next.kg })
            : t("details.weight.nextStep", {
                kg: next.kg,
                left: formatKg(Math.abs(smoothed - next.kg)),
              })}
        </Text>
      )}
      {freshLine !== null && (
        <Text
          style={[
            theme.text.caption,
            { ...theme.font.bodyHeavy, color: theme.color.positiveText },
          ]}
        >
          {freshLine}
        </Text>
      )}
    </View>
  );
};

/** The arrival date, with the weekly rate once there is a trend. */
const ArrivalLine = ({
  arrival,
  trend,
}: {
  arrival: string;
  trend: Progress["trend"];
}) => {
  const { t } = useTranslation();
  const theme = useTheme();
  const capitalized = `${arrival.charAt(0).toUpperCase()}${arrival.slice(1)}`;

  return (
    <Text
      style={[
        theme.text.caption,
        {
          color: theme.color.inkSecondary,
          paddingHorizontal: 16,
          paddingVertical: 12,
        },
      ]}
    >
      {trend === null
        ? t("details.weight.arrival", { arrival: capitalized })
        : t("details.weight.arrivalRate", {
            arrival: capitalized,
            rate: formatKg(trend.ratePerWeekKg, true),
          })}
    </Text>
  );
};

/** How far along the road the trend is, the next step, the target and when it comes. */
const Road = ({ progress, target }: { progress: Progress; target: Target }) => {
  const { t } = useTranslation();
  const theme = useTheme();
  const { trend, projection } = progress;
  // What the scale said last, as the person read it; the trend only stands in before the first reading.
  const current = progress.latestKg ?? trend?.kg ?? null;
  // The path to the target reads the smoothed weight, the same the arrival date is computed on.
  const smoothed = trend?.kg ?? current;

  const arrival = projection === null ? null : formatArrival(projection);

  const separator = {
    backgroundColor: theme.color.line,
    height: StyleSheet.hairlineWidth,
    marginLeft: 16,
  } as const;

  return (
    <View
      style={{
        backgroundColor: theme.color.card,
        borderCurve: "continuous",
        borderRadius: theme.radius.card,
        overflow: "hidden",
      }}
    >
      {current !== null && smoothed !== null && (
        <>
          <RoadPath
            current={current}
            progress={progress}
            smoothed={smoothed}
            target={target}
          />
          <View style={separator} />
        </>
      )}

      <Pressable
        onPress={() => router.push("/settings/profile")}
        accessibilityRole="button"
        accessibilityLabel={t("details.weight.targetLabel", {
          kg: formatTargetKg(target.kg),
        })}
        accessibilityHint={t("details.weight.targetHint")}
        style={({ pressed }) => [
          {
            alignItems: "center",
            flexDirection: "row",
            gap: 8,
            minHeight: 48,
            paddingHorizontal: 16,
          },
          pressed && { backgroundColor: theme.color.surface },
        ]}
      >
        <Text style={[theme.text.body, { color: theme.color.ink, flex: 1 }]}>
          {t("details.weight.target")}
        </Text>
        <Text
          style={[theme.text.body, { color: theme.color.inkSecondary }]}
        >{`${formatTargetKg(target.kg)}\u00A0kg`}</Text>
        <Icon
          name="chevron"
          size={14}
          weight="bold"
          color={theme.color.inkTertiary}
        />
      </Pressable>

      {arrival !== null && (
        <>
          <View style={separator} />
          <ArrivalLine arrival={arrival} trend={trend} />
        </>
      )}
    </View>
  );
};

/** The weight in full, opened from the Progrès curve: the periods, every reading, the road and the target. */
const WeightScreen = () => {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const progress = useProgressStore((state) => state.progress);

  return (
    <View style={{ backgroundColor: theme.color.background, flex: 1 }}>
      <SheetHeader onClose={() => router.back()} />
      <ScrollView
        contentContainerStyle={{
          gap: 12,
          paddingBottom: insets.bottom + 24,
          paddingHorizontal: theme.space.screen,
        }}
      >
        <Text
          accessibilityRole="header"
          style={[
            theme.text.title,
            { color: theme.color.ink, paddingHorizontal: theme.space.xs },
          ]}
        >
          {t("details.weight.title")}
        </Text>
        {progress !== null && <Trajectory progress={progress} />}
        {progress !== null && progress.target !== null && (
          <Road progress={progress} target={progress.target} />
        )}
      </ScrollView>
    </View>
  );
};

export default WeightScreen;
