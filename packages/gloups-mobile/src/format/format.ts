import { DAY_MS } from "@gloups/domain/rules/calendar";
import type { Language } from "@gloups/domain/rules/language";
import type { MealType } from "@gloups/domain/rules/meal";
import * as DateTime from "effect/DateTime";
import { dual } from "effect/Function";
import * as Str from "effect/String";

import { dateFormat } from "../i18n/format.ts";
import type { Written } from "../i18n/format.ts";
import { t } from "../i18n/index.ts";
import type { Clock } from "../i18n/language.ts";

/** French groups thousands with a narrow no-break space, English with a comma. */
const GROUP_SEPARATOR: Record<Language, string> = { en: ",", fr: "\u202F" };

/** The sign a figure is read with: a true minus, not a hyphen. */
export const MINUS_SIGN = "\u2212";

export const formatKcal: Written<number> = dual(
  2,
  (value: number, language: Language) => {
    const grouped = Str.replaceAll(
      String(Math.abs(Math.round(value))),
      /\B(?=(?:\d{3})+(?!\d))/gu,
      GROUP_SEPARATOR[language]
    );

    return value < 0 ? `${MINUS_SIGN}${grouped}` : grouped;
  }
);

export const formatGrams = (value: number): string =>
  `${Math.round(value)}\u00A0g`;

export const formatCalories: Written<number> = dual(
  2,
  (value: number, language: Language) =>
    `${formatKcal(value, language)}\u00A0cal`
);

export const formatMealType: Written<MealType> = dual(
  2,
  (type: MealType, language: Language) => t(language, `common.mealType.${type}`)
);

/**
 * An instant on the phone's clock: "8 h 10" in French, "8:10 AM" or "08:10" in
 * English, with no-break spaces so the hour never wraps away from its minutes.
 */
export const formatTime: Written<number, Clock> = dual(
  2,
  (at: number, { hours24, language, locale }: Clock) => {
    const time = DateTime.toDateUtc(DateTime.makeUnsafe(at));
    const minutes = Str.padStart(String(time.getMinutes()), 2, "0");

    if (language === "fr") {
      return `${time.getHours()}\u00A0h\u00A0${minutes}`;
    }

    if (hours24) {
      return `${Str.padStart(String(time.getHours()), 2, "0")}:${minutes}`;
    }

    return Str.replaceAll(
      dateFormat(
        { hour: "numeric", hour12: true, minute: "2-digit" },
        locale
      ).format(at),
      /\s/gu,
      "\u00A0"
    );
  }
);

/**
 * When the free AI is back, each day that everybody's allowance is spent: it
 * starts again at midnight UTC, which this says on the phone's clock. Say it as
 * the hour of every day: the page may be read long after the failure.
 */
export const formatFreeAgain: Written<number, Clock> = dual(
  2,
  (now: number, clock: Clock) =>
    formatTime((Math.floor(now / DAY_MS) + 1) * DAY_MS, clock)
);
