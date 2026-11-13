import type { MealType, PlannedIngredient } from "@gloups/contracts";

import { currentLocale, t } from "@/i18n";
import { dateFormat } from "@/i18n/format";
import { formatMealType } from "@/lib/format";

const WEIGHT =
  /^(\d+(?:[.,]\d+)?)\s*(kg|kilograms?|kilos?|grammes?|grams?|gr|g|lbs?|oz)\b/i;

const TO_GRAMS: Record<string, number> = {
  kg: 1000,
  kilo: 1000,
  kilogram: 1000,
  kilograms: 1000,
  kilos: 1000,
  lb: 453.6,
  lbs: 453.6,
  oz: 28.35,
};

/**
 * What the plate weighs, from the lines that say a weight. Eggs, spoons and
 * "une pincée" carry none, so the sum is short whenever `exact` is false.
 */
export function plateWeight(ingredients: PlannedIngredient[]): {
  grams: number;
  exact: boolean;
} {
  let grams = 0;
  let exact = true;

  for (const line of ingredients) {
    const match =
      line.quantity === null ? null : WEIGHT.exec(line.quantity.trim());

    if (match === null) {
      exact = false;
      continue;
    }

    grams +=
      Number(match[1].replace(",", ".")) *
      (TO_GRAMS[match[2].toLowerCase()] ?? 1);
  }

  return { exact, grams };
}

/** The order a day is read in: the dessert or snack last, after dinner. */
export const DAY_MOMENTS: MealType[] = [
  "breakfast",
  "lunch",
  "dinner",
  "snack",
];

/** "mardi 10" in French, "Tuesday 10" in English; short gives "mar. 10" and "Tue 10". */
export function dayName(
  date: Date,
  weekday: "long" | "short" = "long",
  locale: string = currentLocale()
): string {
  return t("planning.days.weekdayDay", {
    day: date.getDate(),
    weekday: dateFormat({ weekday }, locale).format(date),
  });
}

/** "Dîner prévu", "Collation prévue": the word agrees with the meal in French. */
export function plannedLabel(mealType: MealType): string {
  const meal = formatMealType(mealType);

  return t(
    mealType === "snack" ? "planning.planned.snack" : "planning.planned.meal",
    { meal, mealLower: meal.toLowerCase() }
  );
}

/**
 * The seven days that can be planned, today first, keyed on the phone's
 * calendar. The labels are in the language of `locale`, so pass the one the
 * screen renders with.
 */
export function weekDays(
  now: Date = new Date(),
  locale: string = currentLocale()
): { date: string; label: string }[] {
  return Array.from({ length: 7 }, (unused, offset) => {
    const day = new Date(now);
    day.setDate(day.getDate() + offset);
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;

    return {
      date,
      label:
        offset === 0
          ? t("planning.days.today")
          : offset === 1
            ? t("planning.days.tomorrow")
            : dayName(day, "long", locale),
    };
  });
}
