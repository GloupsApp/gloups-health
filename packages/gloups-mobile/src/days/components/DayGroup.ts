import type * as Native from "@effect/ui-native/Native";
import * as Arr from "effect/Array";
import type * as Component from "effect/ui/Component";

import { formatCalories, formatMealType } from "#format/format";
import { AnimatedNumber } from "#kit/AnimatedNumber";
import { Eyebrow, Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import type { AbsentMoment } from "../../cards/AbsentMoment.ts";
import type { FindPhoto } from "../../cards/FindPhoto.ts";
import { ROW_INSET } from "../../cards/MealRow.ts";
import type { Moment } from "../moments.ts";

/** Between two rows, past their pictures. */
export const RowLine = <Msg>(h: Look<Msg>) => {
  const { hairline, scheme } = h.reads.app;

  return h.view.style({
    backgroundColor: theme(scheme).color.line,
    height: hairline,
    marginLeft: ROW_INSET,
  });
};

/** What the rows of a day are made with: photos, and somewhere to go. */
type Needs = Component.Requirements<typeof AbsentMoment> | FindPhoto;

export interface Row<Msg> {
  readonly key: string;
  readonly row: Native.NoTextInput<Msg, Needs>;
}

/** Rows on a card, with a line between two of them. */
export const Rows = <Msg>(h: Look<Msg>, rows: readonly Row<Msg>[]) => {
  const { color, radius } = theme(h.reads.app.scheme);

  return h.view
    .style({
      backgroundColor: color.card,
      borderRadius: radius.card,
      overflow: "hidden",
    })
    .children(
      Arr.map(rows, ({ key, row }, index) =>
        h.view.key(key).children(index > 0 && RowLine(h), row)
      )
    );
};

/** A moment of the day: its name, what it comes to, and its rows. */
export const DayGroup = <Msg>(
  h: Look<Msg>,
  {
    index,
    moment: { meals, mealType, totalKcal },
    rows,
  }: {
    readonly moment: Moment;
    /** Its place in the day: a moment can come twice. */
    readonly index: number;
    readonly rows: readonly Row<Msg>[];
  }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return h.view.style({ marginTop: index === 0 ? 28 : 22 }).children(
    h.view
      .style({
        alignItems: "baseline",
        flexDirection: "row",
        justifyContent: "space-between",
        paddingBottom: 6,
        paddingHorizontal: 2 * space.screen,
      })
      .children(
        Eyebrow(h).children(formatMealType(mealType, language)),
        Arr.isReadonlyArrayNonEmpty(meals) &&
          AnimatedNumber(h, {
            key: `total:${index}`,
            props: { value: totalKcal },
            view: ({ shown }) =>
              Text(h, "caption", "inkSecondary").children(
                formatCalories(shown, language)
              ),
          })
      ),
    h.view.style({ marginHorizontal: space.screen }).children(Rows(h, rows))
  );
};
