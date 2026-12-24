import type { Language } from "@gloups/domain/rules/language";
import type { MealType } from "@gloups/domain/rules/meal";
import type { Ingredient } from "@gloups/domain/rules/planned";
import * as Arr from "effect/Array";
import * as DateTime from "effect/DateTime";
import { dual } from "effect/Function";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as Str from "effect/String";

import { formatMealType } from "#format/format";
import { dateFormat, readDecimal, withRank, type Written } from "#i18n/format";
import { t } from "#i18n/index";
import type { Speech } from "#i18n/language";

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

const gramsIn = (quantity: string | null): Option.Option<number> => {
  const { amount, unit } = WEIGHT.exec(Str.trim(quantity ?? ""))?.groups ?? {};

  return amount === undefined || unit === undefined
    ? Option.none()
    : Option.some(
        readDecimal(amount) * (TO_GRAMS.get(Str.toLowerCase(unit)) ?? 1)
      );
};

/**
 * What the plate weighs, from the lines that say a weight. Eggs, spoons and
 * "une pincée" carry none, so the sum is short whenever `exact` is false.
 */
export const plateWeight = (
  ingredients: readonly Pick<Ingredient, "quantity">[]
): { readonly grams: number; readonly exact: boolean } => {
  const weights = Arr.map(ingredients, ({ quantity }) => gramsIn(quantity));

  return {
    exact: Arr.every(weights, Option.isSome),
    grams: Num.sumAll(Arr.getSomes(weights)),
  };
};

/** "Dîner prévu", "Collation prévue": the word agrees with the meal in French. */
export const plannedLabel: Written<MealType> = dual(
  2,
  (mealType: MealType, language: Language) => {
    const meal = formatMealType(mealType, language);

    return t(
      language,
      mealType === "snack" ? "planning.planned.snack" : "planning.planned.meal",
      { meal, mealLower: Str.toLowerCase(meal) }
    );
  }
);

/** How a calendar day is named: `short` for a narrow column. */
interface DayReader extends Speech {
  readonly weekday?: "long" | "short" | undefined;
}

/**
 * A calendar day (YYYY-MM-DD): "mardi 10" in French, "Tuesday 10" in English;
 * short gives "mar. 10" and "Tue 10".
 */
export const dayName: Written<string, DayReader> = dual(
  2,
  (date: string, { language, locale, weekday = "long" }: DayReader) => {
    // A date alone is midnight in UTC, whatever the phone's own clock says.
    const day = DateTime.toDateUtc(DateTime.makeUnsafe(date));

    return t(language, "planning.days.weekdayDay", {
      day: withRank(String(day.getUTCDate()), language),
      weekday: dateFormat({ timeZone: "UTC", weekday }, locale).format(day),
    });
  }
);
