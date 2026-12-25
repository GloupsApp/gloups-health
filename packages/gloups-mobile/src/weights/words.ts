// What the weight curve says, in words.
import type { Language } from "@gloups/domain/rules/language";

import {
  type DateReader,
  formatDay,
  formatKg,
  formatShortDay,
  formatSignedKg,
} from "#format/progress-format";
import { t } from "#i18n/index";

import type { Chart, Told } from "./chart.ts";

/** The curve for a screen reader: what it covers, and how far the weight went. */
export const curveLabel = ({
  chart,
  ...reader
}: DateReader & { readonly chart: Chart | null }): string => {
  const { language } = reader;

  if (chart === null) {
    return t(language, "home.progress.trajectory.curve");
  }

  const { last, period, shown } = chart;
  const [first] = shown;

  return t(language, "home.progress.trajectory.summary", {
    date: formatDay(first.date, reader),
    delta: formatSignedKg(last.smoothedKg - first.smoothedKg, language),
    kg: formatKg(last.smoothedKg, language),
    spoken: t(language, `home.progress.trajectory.periods.${period.id}.spoken`),
  });
};

/** The line over the curve. */
export const readout = ({
  language,
  told,
}: {
  readonly told: Told;
  readonly language: Language;
}): string =>
  told.kind === "ahead"
    ? t(language, "home.progress.trajectory.aheadReadout", {
        date: formatShortDay(told.date, language),
        kg: formatKg(told.kg, language),
      })
    : t(language, "home.progress.trajectory.readout", {
        average: formatKg(told.reading.smoothedKg, language),
        date: formatShortDay(told.reading.date, language),
        kg: formatKg(told.reading.kg, language),
      });

/** The same for a screen reader, as the curve's value. */
export const spokenValue = ({
  told,
  ...reader
}: DateReader & { readonly told: Told }): string => {
  const { language } = reader;

  return told.kind === "ahead"
    ? t(language, "home.progress.trajectory.aheadValue", {
        date: formatDay(told.date, reader),
        kg: formatKg(told.kg, language),
      })
    : t(language, "home.progress.trajectory.value", {
        average: formatKg(told.reading.smoothedKg, language),
        date: formatDay(told.reading.date, reader),
        kg: formatKg(told.reading.kg, language),
      });
};
