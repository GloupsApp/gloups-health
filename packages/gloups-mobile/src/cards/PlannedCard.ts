import type { PlannedMeal } from "@gloups/domain/rules/planned";
import * as Arr from "effect/Array";
import * as Str from "effect/String";

import { formatKcal, formatMealType } from "#format/format";
import { t } from "#i18n/index";
import { DishArt } from "#kit/DishArt";
import type { Look } from "#kit/theme";

import { MealRow, PICTURE } from "./MealRow.ts";
import { plannedLabel } from "./planned.ts";

/**
 * A meal decided but not eaten, as a row of a grouped list. Its drawing is
 * faded, because the day it describes has not happened: its figure is a
 * promise, not a measure.
 */
export const PlannedCard = <Msg>(
  h: Look<Msg>,
  {
    id,
    meal,
    onPress,
    usual = false,
  }: {
    /** Its own among the planned and usual meals drawn beside it. */
    readonly id: string;
    readonly meal: Pick<PlannedMeal, "mealType" | "title" | "totalKcal"> &
      Partial<Pick<PlannedMeal, "batchId">>;
    /** The meal eaten every day at this moment, which one press adds as it is. */
    readonly usual?: boolean | undefined;
    readonly onPress?: Msg | undefined;
  }
) => {
  const { language } = h.reads.app;
  const { mealType, title } = meal;
  const name = formatMealType(mealType, language);
  const mealLower = Str.toLowerCase(name);
  const kcal = formatKcal(meal.totalKcal, language);
  const planned = plannedLabel(mealType, language);
  // A usual snack is only offered after dinner, where it is the dessert.
  const kind = mealType === "snack" ? "snack" : "meal";
  const boxed = typeof meal.batchId === "string";

  return MealRow(h, {
    caption: usual
      ? t(language, `planning.plannedCard.usual.${kind}`, {
          meal: name,
          mealLower,
        })
      : Arr.join(
          boxed
            ? [planned, t(language, "planning.plannedCard.batchBox")]
            : [planned],
          " · "
        ),
    id: `planned:${id}`,
    kcal: meal.totalKcal,
    label: usual
      ? t(language, `planning.plannedCard.usualA11y.${kind}`, {
          kcal,
          mealLower,
          title,
        })
      : t(language, "planning.plannedCard.plannedA11y", {
          kcal,
          planned,
          title,
        }),
    lines: 2,
    onPress,
    picture: h.view
      .style({ opacity: 0.55 })
      .children(DishArt(h, { ...PICTURE, mealType, title })),
    sign: usual ? "plus" : "chevron",
    title,
  });
};
