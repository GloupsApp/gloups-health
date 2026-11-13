import { t } from "@/i18n";
import { formatDecimal } from "@/i18n/format";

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

const month = (index: number) => t(`home.dates.months.${MONTHS[index]}`);

const shortMonth = (index: number) =>
  t(`home.dates.shortMonths.${MONTHS[index]}`);

const weekday = (index: number) => t(`home.dates.weekdays.${WEEKDAYS[index]}`);

const shortWeekday = (index: number) =>
  t(`home.dates.shortWeekdays.${WEEKDAYS[index]}`);

const at = (iso: string) => new Date(`${iso}T12:00:00.000Z`);

/** Past about eleven months, a month name alone could be this year's as well. */
const FAR_MS = 330 * 86_400_000;

const signOf = (value: number): string => {
  if (value > 0) {
    return "+";
  }

  return value < 0 ? "−" : "";
};

/** Kilos with one decimal, a comma in French and a point in English; `signed` writes the + or the minus. */
export const formatKg = (value: number, signed = false): string => {
  const fixed = Math.abs(value).toFixed(1);
  const text = formatDecimal(fixed);

  if (!signed) {
    return value < 0 ? `−${text}` : text;
  }

  return `${signOf(value)}${text}`;
};

/** A target as it was chosen: "75", "72,5". */
export const formatTargetKg = (value: number): string =>
  formatKg(value).replace(/[,.]0$/u, "");

/** When a weigh-in was taken, on the phone's clock: "Lun. 6 oct.", or "lundi 6 octobre" in full. */
export const formatReadingDay = (measuredAt: string, full = false): string => {
  const day = new Date(measuredAt);

  return full
    ? t("home.dates.readingDayFull", {
        day: day.getDate(),
        month: month(day.getMonth()),
        weekday: weekday(day.getDay()),
      })
    : t("home.dates.readingDay", {
        day: day.getDate(),
        month: shortMonth(day.getMonth()),
        weekday: shortWeekday(day.getDay()),
      });
};

/** "12 janvier"; "6 octobre 2027" when the month alone would read as the wrong year. */
export const formatDay = (iso: string): string => {
  const day = at(iso);
  const far = Math.abs(day.getTime() - Date.now()) > FAR_MS;

  const parts = {
    day: day.getUTCDate(),
    month: month(day.getUTCMonth()),
    year: day.getUTCFullYear(),
  };

  return far ? t("home.dates.dayWithYear", parts) : t("home.dates.day", parts);
};

/** "12 sept.", where room is short. */
export const formatShortDay = (iso: string): string =>
  t("home.dates.shortDay", {
    day: at(iso).getUTCDate(),
    month: shortMonth(at(iso).getUTCMonth()),
  });

/** Which part of its month a day falls in. */
const partOfMonth = (day: number): "early" | "mid" | "late" => {
  if (day <= 10) {
    return "early";
  }

  return day <= 20 ? "mid" : "late";
};

/**
 * The date a target is reached, said as honestly as the trend allows: a range
 * while it is uncertain, one day once it is not, an open end when the slow
 * side never arrives. `coarse` says a range spanning months by the projected
 * part of the month: "vers fin février".
 */
export const formatArrival = (
  projection: { onDate: string; earliest: string; latest: string | null },
  coarse = false
): string => {
  const { onDate, earliest, latest } = projection;

  if (latest === null) {
    return t("home.dates.arrival.from", { date: formatDay(earliest) });
  }

  if (earliest === latest) {
    return t("home.dates.arrival.around", { date: formatDay(earliest) });
  }

  const sameMonth = at(earliest).getUTCMonth() === at(latest).getUTCMonth();

  if (coarse && !sameMonth) {
    const part = partOfMonth(at(onDate).getUTCDate());

    return t(`home.dates.arrival.${part}`, {
      month: month(at(onDate).getUTCMonth()),
    });
  }

  return sameMonth
    ? t("home.dates.arrival.betweenSameMonth", {
        from: formatDay(earliest),
        fromDay: at(earliest).getUTCDate(),
        to: formatDay(latest),
      })
    : t("home.dates.arrival.between", {
        from: formatDay(earliest),
        to: formatDay(latest),
      });
};
