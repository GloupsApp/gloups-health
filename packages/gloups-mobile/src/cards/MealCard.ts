import type { BookMeal } from "@gloups/domain/Journal/MonthBook.view";
import { COUNTED_CONFIDENCE, type MealView } from "@gloups/domain/rules/meal";
import * as Arr from "effect/Array";
import * as Str from "effect/String";

import { formatKcal, formatMealType, formatTime } from "#format/format";
import { t } from "#i18n/index";
import { type Look, theme } from "#kit/theme";

import { MealPhoto } from "./MealPhoto.ts";
import { MealRow, PICTURE } from "./MealRow.ts";

/** What the card shows of a meal. A past day's `BookMeal` has it all. */
export type CardMeal = Pick<
  BookMeal,
  | "eatenAt"
  | "id"
  | "mealType"
  | "photos"
  | "source"
  | "title"
  | "totalKcal"
  | "unsure"
>;

/** The same, from a meal of the day's summary. */
export const cardMeal = (meal: MealView): CardMeal => ({
  ...meal,
  unsure: Arr.some(
    meal.items,
    ({ confidence }) => confidence < COUNTED_CONFIDENCE
  ),
});

/** A meal that was eaten, as a row of a grouped list. */
export const MealCard = <Msg>(
  h: Look<Msg>,
  {
    meal,
    moment = true,
    onOpen,
    pending = false,
  }: {
    readonly meal: CardMeal;
    readonly onOpen?: Msg | undefined;
    /** Left out where a heading above already names it. */
    readonly moment?: boolean | undefined;
    /** It waits for a connection: its calories are not known, nor can it open. */
    readonly pending?: boolean | undefined;
  }
) => {
  const { app } = h.reads;
  const { color } = theme(app.scheme);
  const { eatenAt, id, mealType, photos, source, title, totalKcal } = meal;
  const name = formatMealType(mealType, app.language);
  const time = formatTime(eatenAt, app);
  const when = moment ? `${name} · ${time}` : time;

  return MealRow(h, {
    caption: pending ? t(app.language, "logging.mealCard.pending") : when,
    disabled: pending,
    hint: t(app.language, "logging.mealCard.openHint"),
    id: `meal:${id}`,
    kcal: pending ? null : totalKcal,
    label: pending
      ? t(app.language, "logging.mealCard.pendingLabel", { title })
      : t(app.language, "logging.mealCard.label", {
          kcal: formatKcal(totalKcal, app.language),
          moment: Str.toLowerCase(name),
          time,
          title,
        }),
    lines: 1,
    // Something in it the model was not sure of, and nobody has settled yet.
    mark:
      meal.unsure &&
      h.view
        .prop("accessibilityLabel", t(app.language, "logging.mealCard.unsure"))
        .style({
          backgroundColor: color.accent,
          borderRadius: 4,
          height: 8,
          width: 8,
        }),
    onPress: onOpen,
    picture: MealPhoto(h, {
      ...PICTURE,
      mealType,
      photo: photos[0],
      source,
      title,
    }),
    sign: "chevron",
    title,
  });
};
