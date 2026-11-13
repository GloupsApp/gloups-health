import type { Progress } from "@gloups/contracts";
import { router } from "expo-router";
import type { TFunction } from "i18next";
import { memo } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";

import { Tap } from "@/components/tap";
import {
  formatArrival,
  formatKg,
  formatShortDay,
  formatTargetKg,
} from "@/lib/progress-format";
import { useTheme } from "@/theme/use-theme";

import { Trajectory } from "./trajectory";
import { WeighIn } from "./weigh-in";

const DAY_MS = 86_400_000;

const time = (iso: string) => Date.parse(`${iso}T12:00:00.000Z`);

/** The top of Progrès: the weight, a glance at the curve, when the target comes, and the weigh-in. */
export const Summary = memo(
  ({ progress, onWeighed }: { progress: Progress; onWeighed: () => void }) => {
    const theme = useTheme();
    const { t } = useTranslation();
    const { trend, target, projection } = progress;
    // The trend only stands in for the scale before the first reading.
    const current = progress.latestKg ?? trend?.kg ?? null;
    // The 7-day mean, not the trend line: the line extrapolated to today can sit below every reading.
    const averageKg =
      trend === null ? null : (progress.weights.at(-1)?.smoothedKg ?? null);
    const lastWeighIn = progress.weights.at(-1)?.date ?? null;
    const aim =
      projection === null || target === null
        ? null
        : {
            kg: formatTargetKg(target.kg),
            when: formatArrival(projection, true),
          };
    const headline = aim === null ? describe(progress, t) : null;

    // Rounded as it is shown: a delta that reads 0,0 kg is no progress at all.
    const moved =
      target === null || averageKg === null
        ? 0
        : Math.round((averageKg - target.startKg) * 10) / 10;
    const days =
      target === null
        ? 0
        : Math.round(
            (time(progress.month[progress.month.length - 1].date) -
              time(target.startDate)) /
              DAY_MS
          );
    const since =
      days < 1
        ? null
        : days < 14
          ? t("home.progress.summary.sinceDays", { count: days })
          : days < 90
            ? t("home.progress.summary.sinceWeeks", { n: Math.round(days / 7) })
            : t("home.progress.summary.sinceMonths", {
                n: Math.round(days / 30.4),
              });

    return (
      <View
        style={{
          backgroundColor: theme.color.card,
          borderRadius: theme.radius.card,
          borderCurve: "continuous",
          paddingTop: 14,
          paddingHorizontal: 16,
          paddingBottom: 14,
        }}
      >
        {current !== null && (
          <View
            accessible
            accessibilityLabel={
              averageKg === null
                ? t("home.progress.summary.weighInLabel", {
                    kg: formatKg(current),
                  })
                : `${t("home.progress.summary.averageLabel", { kg: formatKg(averageKg) })}${
                    moved === 0 || since === null
                      ? ""
                      : t("home.progress.summary.movedLabel", {
                          kg: formatKg(moved, true),
                          since,
                        })
                  }${
                    lastWeighIn === null || progress.latestKg === null
                      ? ""
                      : t("home.progress.summary.lastLabel", {
                          date: formatShortDay(lastWeighIn),
                          kg: formatKg(progress.latestKg),
                        })
                  }`
            }
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "baseline",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.6}
                style={[
                  theme.text.figureLarge,
                  { flexShrink: 1, color: theme.color.ink },
                ]}
              >
                {formatKg(averageKg ?? current)}
                <Text
                  style={[
                    theme.text.label,
                    { color: theme.color.inkSecondary },
                  ]}
                >
                  {"\u00a0kg"}
                </Text>
              </Text>
              {averageKg !== null && moved !== 0 && since !== null && (
                <Text
                  style={[
                    theme.text.caption,
                    { color: theme.color.inkSecondary },
                  ]}
                >
                  {t("home.progress.summary.moved", {
                    kg: formatKg(moved, true),
                    since,
                  })}
                </Text>
              )}
            </View>
            <Text
              style={[theme.text.caption, { color: theme.color.inkSecondary }]}
            >
              {averageKg === null
                ? lastWeighIn === null
                  ? t("home.progress.summary.weighIn")
                  : t("home.progress.summary.weighInOn", {
                      date: formatShortDay(lastWeighIn),
                    })
                : lastWeighIn === null || progress.latestKg === null
                  ? t("home.progress.summary.average")
                  : t("home.progress.summary.averageWithWeighIn", {
                      date: formatShortDay(lastWeighIn),
                      kg: formatKg(progress.latestKg),
                    })}
            </Text>
          </View>
        )}

        <Trajectory progress={progress} compact />

        {aim !== null && (
          <Text
            style={[
              theme.text.label,
              { ...theme.font.body, marginTop: 8, color: theme.color.ink },
            ]}
          >
            {t("home.progress.summary.aimBefore", { kg: aim.kg })}
            <Text style={theme.font.bodyHeavy}>{aim.when}</Text>
            {t("home.progress.summary.aimAfter")}
          </Text>
        )}
        {headline !== null && (
          <View style={{ marginTop: current === null ? 0 : 8 }}>
            <Text style={[theme.text.label, { color: theme.color.ink }]}>
              {headline.title}
            </Text>
            {headline.line !== null &&
              (progress.noProjection === "reached" ? (
                <Tap
                  onPress={() => router.push("/settings/profile")}
                  accessibilityRole="link"
                  style={{
                    minHeight: 44,
                    justifyContent: "center",
                    alignSelf: "flex-start",
                  }}
                >
                  <Text
                    style={[theme.text.meta, { color: theme.color.accentText }]}
                  >
                    {headline.line}
                  </Text>
                </Tap>
              ) : (
                <Text
                  style={[
                    theme.text.caption,
                    { color: theme.color.inkSecondary },
                  ]}
                >
                  {headline.line}
                </Text>
              ))}
          </View>
        )}

        <WeighIn onSaved={onWeighed} />
      </View>
    );
  }
);

/** What the card says under the curve when no date can be given, for each way the road can stand. */
function describe(
  progress: Progress,
  t: TFunction
): { title: string; line: string | null } {
  const { trend } = progress;

  const pace =
    trend === null
      ? null
      : t("home.progress.kgPerWeek", {
          kg: formatKg(trend.ratePerWeekKg, true),
        });

  switch (progress.noProjection) {
    case "few_weights": {
      const missing = progress.weighInsMissing;

      return {
        line: t("home.progress.summary.fewWeights.line"),
        title: t("home.progress.summary.fewWeights.title", { count: missing }),
      };
    }

    case "reached": {
      return {
        title: t("home.progress.summary.reached.title"),
        line: t("home.progress.summary.reached.line"),
      };
    }
    case "plateau": {
      return {
        title: t("home.progress.summary.plateau.title"),
        line: t("home.progress.summary.plateau.line"),
      };
    }
    case "wrong_way": {
      return {
        title:
          trend!.ratePerWeekKg > 0
            ? t("home.progress.summary.wrongWay.up", {
                kg: formatKg(Math.abs(trend!.ratePerWeekKg)),
              })
            : t("home.progress.summary.wrongWay.down", {
                kg: formatKg(Math.abs(trend!.ratePerWeekKg)),
              }),
        line: t("home.progress.summary.wrongWay.line"),
      };
    }
    case "too_far": {
      return { title: t("home.progress.summary.tooFar"), line: pace };
    }
    default: {
      if (progress.latestKg === null) {
        return {
          title: t("home.progress.summary.noWeighIn.title"),
          line: t("home.progress.summary.noWeighIn.line"),
        };
      }
      return {
        title: t("home.progress.summary.stable.title"),
        line:
          trend !== null && Math.abs(trend.ratePerWeekKg) >= 0.1
            ? t("home.progress.summary.stable.drift", { pace })
            : t("home.progress.summary.stable.holds"),
      };
    }
  }
}
