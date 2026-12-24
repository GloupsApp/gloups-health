// What the top of the progress page says of the road, for each way it can go.
import type { Language } from "@gloups/domain/rules/language";
import type { Progress } from "@gloups/domain/rules/progress";

import { formatKg, formatSignedKg } from "#format/progress-format";
import { t } from "#i18n/index";

/** What the card says when no date can be given: a title, and a line under it when there is more to say. */
export interface Headline {
  readonly title: string;
  readonly line: string | null;
}

/** A pace, such as "−0.4 kg a week". */
export const kgPerWeek = ({
  language,
  rate,
}: {
  readonly rate: number;
  readonly language: Language;
}): string =>
  t(language, "home.progress.kgPerWeek", {
    kg: formatSignedKg(rate, language),
  });

const steady = (
  { latestKg, trend }: Progress,
  language: Language
): Headline => {
  if (latestKg === null) {
    return {
      line: t(language, "home.progress.summary.noWeighIn.line"),
      title: t(language, "home.progress.summary.noWeighIn.title"),
    };
  }

  return {
    line:
      trend !== null && Math.abs(trend.ratePerWeekKg) >= 0.1
        ? t(language, "home.progress.summary.stable.drift", {
            pace: kgPerWeek({ language, rate: trend.ratePerWeekKg }),
          })
        : t(language, "home.progress.summary.stable.holds"),
    title: t(language, "home.progress.summary.stable.title"),
  };
};

export const headlineOf = ({
  language,
  report,
}: {
  readonly report: Progress;
  readonly language: Language;
}): Headline => {
  const rate = report.trend?.ratePerWeekKg ?? 0;

  switch (report.noProjection) {
    case "few_weights":
      return {
        line: t(language, "home.progress.summary.fewWeights.line"),
        title: t(language, "home.progress.summary.fewWeights.title", {
          count: report.weighInsMissing,
        }),
      };

    case "reached":
      return {
        line: t(language, "home.progress.summary.reached.line"),
        title: t(language, "home.progress.summary.reached.title"),
      };

    case "plateau":
      return {
        line: t(language, "home.progress.summary.plateau.line"),
        title: t(language, "home.progress.summary.plateau.title"),
      };

    case "wrong_way":
      return {
        line: t(language, "home.progress.summary.wrongWay.line"),
        title: t(
          language,
          rate > 0
            ? "home.progress.summary.wrongWay.up"
            : "home.progress.summary.wrongWay.down",
          { kg: formatKg(Math.abs(rate), language) }
        ),
      };

    case "too_far":
      return {
        line: report.trend === null ? null : kgPerWeek({ language, rate }),
        title: t(language, "home.progress.summary.tooFar"),
      };

    default:
      return steady(report, language);
  }
};

/** How long the road has run, in the unit a person would use for it. Null on its first day. */
export const sinceLabel = ({
  days,
  language,
}: {
  readonly days: number;
  readonly language: Language;
}): string | null => {
  if (days < 1) {
    return null;
  }

  if (days < 14) {
    return t(language, "home.progress.summary.sinceDays", { count: days });
  }

  return days < 90
    ? t(language, "home.progress.summary.sinceWeeks", {
        n: Math.round(days / 7),
      })
    : t(language, "home.progress.summary.sinceMonths", {
        n: Math.round(days / 30.4),
      });
};
