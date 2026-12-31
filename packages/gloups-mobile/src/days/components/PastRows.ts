import * as Arr from "effect/Array";
import * as Str from "effect/String";

import { formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { beside } from "#kit/beside";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { DayTotal } from "../../cards/DayTotal.ts";
import { type CardMeal, MealCard } from "../../cards/MealCard.ts";
import type { PastDay } from "../past.ts";
import { RowLine } from "./DayGroup.ts";

/** A row of the journal under today: a day's name, one of its meals, or its end. */
type PastRow = {
  readonly key: string;
  readonly day: PastDay;
} & (
  | { readonly kind: "name" | "end" }
  | {
      readonly kind: "meal";
      readonly meal: CardMeal;
      readonly isFirst: boolean;
    }
);

/** The days one after the other: a list draws only the rows on screen. */
export const pastRows = (days: readonly PastDay[]): readonly PastRow[] =>
  Arr.flatMap(days, (day) => [
    { day, key: `name:${day.date}`, kind: "name" as const },
    ...Arr.map(day.meals, (meal, index) => ({
      day,
      isFirst: index === 0,
      // Two answers can each hold a meal that was moved between them.
      key: `meal:${day.date}:${meal.id}`,
      kind: "meal" as const,
      meal,
    })),
    { day, key: `end:${day.date}`, kind: "end" as const },
  ]);

/** Until it is drawn: how tall it is at the usual text size, in points. */
const SIZES = { end: 57, meal: 64, name: 76 } as const;
export const sizeOf = ({ kind }: PastRow): number => SIZES[kind];

interface Said {
  /** What the day is called. */
  readonly label: string;
  /** What it asked of the person, once their profile was filled in. */
  readonly objective: number | undefined;
}

const DayName = <Msg>(
  h: Look<Msg>,
  {
    day: { date, totalKcal },
    label,
    objective,
    onOpen,
  }: Said & { readonly day: PastDay; readonly onOpen: Msg }
) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const kcal = formatKcal(totalKcal, language);
  const { fill, row } = beside(h);

  return Tap(h, { id: `day:${date}`, onPress: onOpen })
    .props({
      accessibilityHint: t(language, "home.today.day.hint"),
      accessibilityLabel:
        objective === undefined
          ? t(language, "home.today.day.label", { kcal, label })
          : t(language, "home.today.day.labelWithObjective", {
              kcal,
              label,
              objective: formatKcal(objective, language),
            }),
    })
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: space.sm,
      minHeight: 44,
      paddingLeft: 2 * space.screen,
      paddingRight: space.xl,
    })
    .children(
      h.view
        .style({ alignItems: "center", columnGap: space.sm, flex: 1, ...row })
        .children(
          Text(h, "heading")
            .props({
              adjustsFontSizeToFit: true,
              minimumFontScale: 0.6,
              numberOfLines: 1,
            })
            .style(fill)
            .children(label),
          DayTotal(h, { objective, total: totalKcal })
        ),
      Icon({
        color: color.inkTertiary,
        name: "chevron",
        size: 13,
        weight: "bold",
      })
    );
};

/** A past day ends on a way to add to it, as the last row of its card. */
const DayEnd = <Msg>(
  h: Look<Msg>,
  {
    day: { date },
    label,
    onAdd,
  }: Said & { readonly day: PastDay; readonly onAdd: Msg }
) => {
  const { language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);

  return h.view
    .style({
      backgroundColor: color.card,
      borderBottomLeftRadius: radius.card,
      borderBottomRightRadius: radius.card,
      marginHorizontal: space.screen,
    })
    .children(
      RowLine(h),
      Tap(h, { id: `add:${date}`, onPress: onAdd })
        .prop(
          "accessibilityLabel",
          t(language, "home.today.day.add", {
            // French writes the day small inside a sentence.
            day: language === "fr" ? Str.toLowerCase(label) : label,
          })
        )
        .style({
          alignItems: "center",
          flexDirection: "row",
          gap: 12,
          minHeight: 56,
          paddingLeft: space.lg,
        })
        .children(
          h.view
            .style({
              alignItems: "center",
              height: 32,
              justifyContent: "center",
              width: 44,
            })
            .children(
              Icon({
                color: color.accentText,
                name: "plus",
                size: 17,
                weight: "bold",
              })
            ),
          Text(h, "body", "accentText").children(
            t(language, "home.today.day.addToDay")
          )
        )
    );
};

/** Draws a row, whose margins are inside it: a list measures no margin. */
export const PastRowView = <Msg>(
  h: Look<Msg>,
  {
    onAdd,
    onOpenDay,
    onOpenMeal,
    row,
    ...said
  }: Said & {
    readonly row: PastRow;
    readonly onAdd: Msg;
    readonly onOpenDay: Msg;
    readonly onOpenMeal: Msg;
  }
) => {
  const { color, radius, space } = theme(h.reads.app.scheme);

  switch (row.kind) {
    case "name":
      return h.view
        .style({ paddingBottom: space.xs, paddingTop: 28 })
        .children(DayName(h, { ...said, day: row.day, onOpen: onOpenDay }));
    case "end":
      return h.view.children(DayEnd(h, { ...said, day: row.day, onAdd }));
    default: {
      const corner = row.isFirst ? radius.card : 0;

      return h.view.children(
        h.view
          .style({
            backgroundColor: color.card,
            borderTopLeftRadius: corner,
            borderTopRightRadius: corner,
            marginHorizontal: space.screen,
            overflow: "hidden",
          })
          .children(
            !row.isFirst && RowLine(h),
            MealCard(h, { meal: row.meal, onOpen: onOpenMeal })
          )
      );
    }
  }
};
