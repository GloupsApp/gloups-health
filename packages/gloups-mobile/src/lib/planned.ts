import type { MealType, PlannedIngredient } from "@gloups/contracts";

import { currentLocale, t } from "@/i18n";
import { dateFormat } from "@/i18n/format";
import { formatMealType } from "@/lib/format";

const WEIGHT =
  /^(?<amount>\d+(?:[.,]\d+)?)\s*(?<unit>kg|kilograms?|kilos?|grammes?|grams?|gr|g|lbs?|oz)\b/iu;

/** Grams per unit; the units of grams are left out and count as one. */
const TO_GRAMS = new Map([
  ["kg", 1000],
  ["kilo", 1000],
  ["kilogram", 1000],
  ["kilograms", 1000],
  ["kilos", 1000],
  ["lb", 453.6],
  ["lbs", 453.6],
  ["oz", 28.35],
]);

export interface PlateWeight {
  grams: number;
  exact: boolean;
}

/**
 * What the plate weighs, from the lines that say a weight. Eggs, spoons and
 * "une pincée" carry none, so the sum is short whenever `exact` is false.
 */
export const plateWeight = (ingredients: PlannedIngredient[]): PlateWeight => {
  let grams = 0;
  let exact = true;

  for (const line of ingredients) {
    const match =
      line.quantity === null ? null : WEIGHT.exec(line.quantity.trim());

    const amount = match?.groups?.["amount"];
    const unit = match?.groups?.["unit"];

    if (amount === undefined || unit === undefined) {
      exact = false;
      continue;
    }

    grams +=
      Number(amount.replace(",", ".")) *
      (TO_GRAMS.get(unit.toLowerCase()) ?? 1);
  }

  return { exact, grams };
};

/** The order a day is read in: the dessert or snack last, after dinner. */
export const DAY_MOMENTS: MealType[] = [
  "breakfast",
  "lunch",
  "dinner",
  "snack",
];

/** "mardi 10" in French, "Tuesday 10" in English; short gives "mar. 10" and "Tue 10". */
export const dayName = (
  date: Date,
  weekday: "long" | "short" = "long",
  locale: string = currentLocale()
): string =>
  t("planning.days.weekdayDay", {
    day: date.getDate(),
    weekday: dateFormat({ weekday }, locale).format(date),
  });

/** "Dîner prévu", "Collation prévue": the word agrees with the meal in French. */
export const plannedLabel = (mealType: MealType): string => {
  const meal = formatMealType(mealType);

  return t(
    mealType === "snack" ? "planning.planned.snack" : "planning.planned.meal",
    { meal, mealLower: meal.toLowerCase() }
  );
};

const dayLabel = (offset: number, day: Date, locale: string): string => {
  if (offset === 0) {
    return t("planning.days.today");
  }

  if (offset === 1) {
    return t("planning.days.tomorrow");
  }

  return dayName(day, "long", locale);
};

/**
 * The seven days that can be planned, today first, keyed on the phone's
 * calendar. The labels are in the language of `locale`, so pass the one the
 * screen renders with.
 */
export const weekDays = (
  now: Date = new Date(),
  locale: string = currentLocale()
): { date: string; label: string }[] =>
  Array.from({ length: 7 }, (unused, offset) => {
    const day = new Date(now);
    day.setDate(day.getDate() + offset);
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;

    return { date, label: dayLabel(offset, day, locale) };
  });
