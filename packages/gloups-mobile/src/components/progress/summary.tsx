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

/** What the card says when no date can be given: a title, and a line under it when there is more to say. */
interface Headline {
  title: string;
  line: string | null;
}

/** What the card says under the curve when no date can be given, for each way the road can stand. */
const describe = (progress: Progress, t: TFunction): Headline => {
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
        line: t("home.progress.summary.reached.line"),
        title: t("home.progress.summary.reached.title"),
      };
    }

    case "plateau": {
      return {
        line: t("home.progress.summary.plateau.line"),
        title: t("home.progress.summary.plateau.title"),
      };
    }

    case "wrong_way": {
      // The road only goes the wrong way once a trend has been drawn.
      const rate = trend?.ratePerWeekKg ?? 0;

      return {
        line: t("home.progress.summary.wrongWay.line"),
        title:
          rate > 0
            ? t("home.progress.summary.wrongWay.up", {
                kg: formatKg(Math.abs(rate)),
              })
            : t("home.progress.summary.wrongWay.down", {
                kg: formatKg(Math.abs(rate)),
              }),
      };
    }

    case "too_far": {
      return { line: pace, title: t("home.progress.summary.tooFar") };
    }

    default: {
      if (progress.latestKg === null) {
        return {
          line: t("home.progress.summary.noWeighIn.line"),
          title: t("home.progress.summary.noWeighIn.title"),
        };
      }

      return {
        line:
          trend !== null && Math.abs(trend.ratePerWeekKg) >= 0.1
            ? t("home.progress.summary.stable.drift", { pace })
            : t("home.progress.summary.stable.holds"),
        title: t("home.progress.summary.stable.title"),
      };
    }
  }
};

/** How long the road has run, in the unit a person would use for it. */
const sinceLabel = (days: number, t: TFunction): string | null => {
  if (days < 1) {
    return null;
  }

  if (days < 14) {
    return t("home.progress.summary.sinceDays", { count: days });
  }

  return days < 90
    ? t("home.progress.summary.sinceWeeks", { n: Math.round(days / 7) })
    : t("home.progress.summary.sinceMonths", { n: Math.round(days / 30.4) });
};

/** What the top of the card knows of the weight. */
interface ReadingFacts {
  /** The last reading, or the trend before the first one. */
  current: number;
  /** The 7-day mean, once there is a trend. */
  averageKg: number | null;
  /** The change since the start, rounded as it is shown. */
  moved: number;
  since: string | null;
  lastWeighIn: string | null;
  latestKg: number | null;
}

/** The figure, the way it moved and the last reading, read in one go by VoiceOver. */
const readingLabel = (
  { current, averageKg, moved, since, lastWeighIn, latestKg }: ReadingFacts,
  t: TFunction
): string => {
  if (averageKg === null) {
    return t("home.progress.summary.weighInLabel", { kg: formatKg(current) });
  }

  const movedPart =
    moved === 0 || since === null
      ? ""
      : t("home.progress.summary.movedLabel", {
          kg: formatKg(moved, true),
          since,
        });

  const lastPart =
    lastWeighIn === null || latestKg === null
      ? ""
      : t("home.progress.summary.lastLabel", {
          date: formatShortDay(lastWeighIn),
          kg: formatKg(latestKg),
        });

  return `${t("home.progress.summary.averageLabel", { kg: formatKg(averageKg) })}${movedPart}${lastPart}`;
};

/** Under the figure: what it is, a reading or the week's mean, and the day of the last reading. */
const readingCaption = (
  averageKg: number | null,
  lastWeighIn: string | null,
  latestKg: number | null,
  t: TFunction
): string => {
  if (averageKg === null) {
    return lastWeighIn === null
      ? t("home.progress.summary.weighIn")
      : t("home.progress.summary.weighInOn", {
          date: formatShortDay(lastWeighIn),
        });
  }

  return lastWeighIn === null || latestKg === null
    ? t("home.progress.summary.average")
    : t("home.progress.summary.averageWithWeighIn", {
        date: formatShortDay(lastWeighIn),
        kg: formatKg(latestKg),
      });
};

/** The headline under the curve; when the target is reached, its line leads to the profile. */
const HeadlineNote = ({
  headline,
  reached,
  spaced,
}: {
  headline: Headline;
  reached: boolean;
  spaced: boolean;
}) => {
  const theme = useTheme();

  return (
    <View style={{ marginTop: spaced ? 8 : 0 }}>
      <Text style={[theme.text.label, { color: theme.color.ink }]}>
        {headline.title}
      </Text>
      {headline.line !== null &&
        (reached ? (
          <Tap
            onPress={() => router.push("/settings/profile")}
            accessibilityRole="link"
            style={{
              alignSelf: "flex-start",
              justifyContent: "center",
              minHeight: 44,
            }}
          >
            <Text style={[theme.text.meta, { color: theme.color.accentText }]}>
              {headline.line}
            </Text>
          </Tap>
        ) : (
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {headline.line}
          </Text>
        ))}
    </View>
  );
};

/** The weight in large, how far it moved, and what the figure is. */
const Reading = ({ facts }: { facts: ReadingFacts }) => {
  const theme = useTheme();
  const { t } = useTranslation();
  const { current, averageKg, moved, since, lastWeighIn, latestKg } = facts;

  return (
    <View accessible accessibilityLabel={readingLabel(facts, t)}>
      <View
        style={{
          alignItems: "baseline",
          flexDirection: "row",
          gap: 12,
          justifyContent: "space-between",
        }}
      >
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.6}
          style={[
            theme.text.figureLarge,
            { color: theme.color.ink, flexShrink: 1 },
          ]}
        >
          {formatKg(averageKg ?? current)}
          <Text style={[theme.text.label, { color: theme.color.inkSecondary }]}>
            {"\u00A0kg"}
          </Text>
        </Text>
        {averageKg !== null && moved !== 0 && since !== null && (
          <Text
            style={[theme.text.caption, { color: theme.color.inkSecondary }]}
          >
            {t("home.progress.summary.moved", {
              kg: formatKg(moved, true),
              since,
            })}
          </Text>
        )}
      </View>
      <Text style={[theme.text.caption, { color: theme.color.inkSecondary }]}>
        {readingCaption(averageKg, lastWeighIn, latestKg, t)}
      </Text>
    </View>
  );
};

/** The top of Progrès: the weight, a glance at the curve, when the target comes, and the weigh-in. */
const SummaryView = ({
  progress,
  onWeighed,
}: {
  progress: Progress;
  onWeighed: () => void;
}) => {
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

  const lastDay = progress.month.at(-1);

  const days =
    target === null || lastDay === undefined
      ? 0
      : Math.round((time(lastDay.date) - time(target.startDate)) / DAY_MS);

  const since = sinceLabel(days, t);

  return (
    <View
      style={{
        backgroundColor: theme.color.card,
        borderCurve: "continuous",
        borderRadius: theme.radius.card,
        paddingBottom: 14,
        paddingHorizontal: 16,
        paddingTop: 14,
      }}
    >
      {current !== null && (
        <Reading
          facts={{
            averageKg,
            current,
            lastWeighIn,
            latestKg: progress.latestKg,
            moved,
            since,
          }}
        />
      )}

      <Trajectory progress={progress} compact />

      {aim !== null && (
        <Text
          style={[
            theme.text.label,
            { ...theme.font.body, color: theme.color.ink, marginTop: 8 },
          ]}
        >
          {t("home.progress.summary.aimBefore", { kg: aim.kg })}
          <Text style={theme.font.bodyHeavy}>{aim.when}</Text>
          {t("home.progress.summary.aimAfter")}
        </Text>
      )}
      {headline !== null && (
        <HeadlineNote
          headline={headline}
          reached={progress.noProjection === "reached"}
          spaced={current !== null}
        />
      )}

      <WeighIn onSaved={onWeighed} />
    </View>
  );
};

export const Summary = memo(SummaryView);
