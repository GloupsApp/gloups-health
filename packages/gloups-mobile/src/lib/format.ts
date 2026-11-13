import type { MealType } from "@gloups/contracts";

import { currentLanguage, t } from "@/i18n";
import { dateFormat } from "@/i18n/format";

const NARROW_NO_BREAK_SPACE = "\u202F";
const MINUS_SIGN = "−";

/** French groups thousands with a narrow no-break space, English with a comma. */
function groupSeparator(): string {
  return currentLanguage() === "fr" ? NARROW_NO_BREAK_SPACE : ",";
}

export function formatKcal(value: number): string {
  const grouped = String(Math.abs(Math.round(value))).replaceAll(
    /\B(?=(\d{3})+(?!\d))/g,
    groupSeparator()
  );

  return value < 0 ? `${MINUS_SIGN}${grouped}` : grouped;
}

export function formatGrams(value: number): string {
  return `${Math.round(value)} g`;
}

export function formatCalories(value: number): string {
  return `${formatKcal(value)} cal`;
}

export function formatMealType(type: MealType): string {
  return t(`common.mealType.${type}`);
}

/**
 * "8 h 10" in French, "8:10 AM" in American English, with no-break spaces so
 * the hour never wraps away from its minutes.
 */
export function formatTime(date: Date): string {
  if (currentLanguage() === "fr") {
    return `${date.getHours()} h ${String(date.getMinutes()).padStart(2, "0")}`;
  }

  return dateFormat({ hour: "numeric", minute: "2-digit" })
    .format(date)
    .replaceAll(/\s/g, " ");
}
