import { DAY_MS } from "@gloups/domain/rules/calendar";
import type { Language } from "@gloups/domain/rules/language";
import type { Projection } from "@gloups/domain/rules/progress";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import { dual } from "effect/Function";
import * as Str from "effect/String";

import { formatDecimal, withRank } from "../i18n/format.ts";
import type { Written } from "../i18n/format.ts";
import { t } from "../i18n/index.ts";
import { MINUS_SIGN } from "./format.ts";

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
] as const;

const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

const month = (index: number, language: Language) =>
  t(language, `home.dates.months.${Arr.getUnsafe(MONTHS, index)}`);

const shortMonth = (index: number, language: Language) =>
  t(language, `home.dates.shortMonths.${Arr.getUnsafe(MONTHS, index)}`);

/** Noon UTC on a calendar day, `YYYY-MM-DD`. */
const at = (day: string) =>
  DateTime.toDateUtc(DateTime.makeUnsafe(`${day}T12:00:00.000Z`));

/** Past about eleven months, a month name alone could be this year's as well. */
const FAR_MS = 330 * DAY_MS;

/** Kilos with one decimal: "72,5" in French, "72.5" in English. */
export const formatKg: Written<number> = dual(
  2,
  (value: number, language: Language) =>
    `${value < 0 ? MINUS_SIGN : ""}${formatDecimal(Math.abs(value).toFixed(1), language)}`
);

/** A change in kilos, with its sign: "+0,4". */
export const formatSignedKg: Written<number> = dual(
  2,
  (value: number, language: Language) =>
    `${value > 0 ? "+" : ""}${formatKg(value, language)}`
);

/** A target as it was chosen: "75", "72,5". */
export const formatTargetKg: Written<number> = dual(
  2,
  (value: number, language: Language) =>
    Str.replace(formatKg(value, language), /[,.]0$/u, "")
);

/** When a weigh-in was taken, on the phone's clock: "Lun. 6 oct.". */
export const formatReadingDay: Written<number> = dual(
  2,
  (measuredAt: number, language: Language) => {
    const day = DateTime.toDateUtc(DateTime.makeUnsafe(measuredAt));

    return t(language, "home.dates.readingDay", {
      day: withRank(String(day.getDate()), language),
      month: shortMonth(day.getMonth(), language),
      weekday: t(
        language,
        `home.dates.shortWeekdays.${Arr.getUnsafe(WEEKDAYS, day.getDay())}`
      ),
    });
  }
);

/** The same in full, for a screen reader: "lundi 6 octobre". */
export const formatFullReadingDay: Written<number> = dual(
  2,
  (measuredAt: number, language: Language) => {
    const day = DateTime.toDateUtc(DateTime.makeUnsafe(measuredAt));

    return t(language, "home.dates.readingDayFull", {
      day: withRank(String(day.getDate()), language),
      month: month(day.getMonth(), language),
      weekday: t(
        language,
        `home.dates.weekdays.${Arr.getUnsafe(WEEKDAYS, day.getDay())}`
      ),
    });
  }
);

/** Who reads a date, and when: a far one needs its year. */
export interface DateReader {
  readonly language: Language;
  /** In milliseconds. */
  readonly now: number;
}

/** "12 janvier"; "6 octobre 2027" when the month alone would read as the wrong year. */
export const formatDay: Written<string, DateReader> = dual(
  2,
  (date: string, { language, now }: DateReader) => {
    const day = at(date);

    const parts = {
      day: withRank(String(day.getUTCDate()), language),
      month: month(day.getUTCMonth(), language),
      year: day.getUTCFullYear(),
    };

    return Math.abs(day.getTime() - now) > FAR_MS
      ? t(language, "home.dates.dayWithYear", parts)
      : t(language, "home.dates.day", parts);
  }
);

/** "12 sept.", where room is short. */
export const formatShortDay: Written<string> = dual(
  2,
  (date: string, language: Language) =>
    t(language, "home.dates.shortDay", {
      day: withRank(String(at(date).getUTCDate()), language),
      month: shortMonth(at(date).getUTCMonth(), language),
    })
);

/** Which part of its month a day falls in. */
const partOfMonth = (day: number): "early" | "mid" | "late" => {
  if (day <= 10) {
    return "early";
  }

  return day <= 20 ? "mid" : "late";
};

/** Of the same year too: "between the 6th and 9 October 2027" is not a year. */
const inOneMonth = (from: string, to: string): boolean =>
  Str.slice(from, 0, 7) === Str.slice(to, 0, 7);

/**
 * The date a target is reached, said as honestly as the trend allows: a range
 * while it is uncertain, one day once it is not, an open end when the slow
 * side never arrives.
 */
export const formatArrival: Written<Projection, DateReader> = dual(
  2,
  ({ earliest, latest }: Projection, reader: DateReader) => {
    const { language } = reader;
    const from = formatDay(earliest, reader);

    if (latest === null) {
      return t(language, "home.dates.arrival.from", { date: from });
    }

    if (earliest === latest) {
      return t(language, "home.dates.arrival.around", { date: from });
    }

    const to = formatDay(latest, reader);

    return inOneMonth(earliest, latest)
      ? t(language, "home.dates.arrival.betweenSameMonth", {
          from,
          fromDay: withRank(String(at(earliest).getUTCDate()), language),
          to,
        })
      : t(language, "home.dates.arrival.between", { from, to });
  }
);

/**
 * The same where room is short: a range spanning months is said by the
 * projected part of the month, "vers fin février".
 */
export const formatRoughArrival: Written<Projection, DateReader> = dual(
  2,
  (projection: Projection, reader: DateReader) => {
    const { onDate, earliest, latest } = projection;

    if (latest === null || inOneMonth(earliest, latest)) {
      return formatArrival(projection, reader);
    }

    const { language } = reader;

    return t(
      language,
      `home.dates.arrival.${partOfMonth(at(onDate).getUTCDate())}`,
      { month: month(at(onDate).getUTCMonth(), language) }
    );
  }
);
