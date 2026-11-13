import type { MealType } from "@gloups/contracts";

import { currentLanguage, t } from "@/i18n";
import { dateFormat } from "@/i18n/format";

const NARROW_NO_BREAK_SPACE = "\u202F";
const MINUS_SIGN = "−";

/** French groups thousands with a narrow no-break space, English with a comma. */
const groupSeparator = (): string =>
  currentLanguage() === "fr" ? NARROW_NO_BREAK_SPACE : ",";

export const formatKcal = (value: number): string => {
  const grouped = String(Math.abs(Math.round(value))).replaceAll(
    /\B(?=(?:\d{3})+(?!\d))/gu,
    groupSeparator()
  );

  return value < 0 ? `${MINUS_SIGN}${grouped}` : grouped;
};

export const formatGrams = (value: number): string => `${Math.round(value)} g`;

export const formatCalories = (value: number): string =>
  `${formatKcal(value)} cal`;

export const formatMealType = (type: MealType): string =>
  t(`common.mealType.${type}`);

/**
 * "8 h 10" in French, "8:10 AM" in American English, with no-break spaces so
 * the hour never wraps away from its minutes.
 */
export const formatTime = (date: Date): string => {
  if (currentLanguage() === "fr") {
    return `${date.getHours()} h ${String(date.getMinutes()).padStart(2, "0")}`;
  }

  return dateFormat({ hour: "numeric", minute: "2-digit" })
    .format(date)
    .replaceAll(/\s/gu, " ");
};
