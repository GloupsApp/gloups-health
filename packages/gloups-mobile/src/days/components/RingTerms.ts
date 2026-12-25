import { ring as COLOR } from "@gloups/ui/tokens";

import { formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { AnimatedNumber } from "#kit/AnimatedNumber";
import { beside } from "#kit/beside";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { figuresOf, movedNote, type Said } from "../ring.ts";

/** A name, its figure, and what the figure is measured in or against. */
const Term = <Msg>(
  h: Look<Msg>,
  {
    aside = "cal",
    asideColor = COLOR.inkDim,
    color = COLOR.ink,
    id,
    kcal,
    label,
    name,
    note = null,
    onPress,
  }: {
    readonly id: string;
    readonly name: string;
    readonly kcal: number;
    readonly color?: string;
    readonly aside?: string;
    readonly asideColor?: string;
    /** A small line under the figure. */
    readonly note?: string | null;
    /** What a screen reader says of it. */
    readonly label: string;
    readonly onPress: Msg;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { text } = theme(scheme);
  const line = Text(h, "caption")
    .prop("numberOfLines", 1)
    .style({ color: COLOR.inkDim });

  return Tap(h, { hitSlop: { left: 8, right: 8 }, id, onPress })
    .prop("accessibilityLabel", label)
    .children(
      line.children(name),
      AnimatedNumber(h, {
        key: id,
        props: { value: kcal },
        view: ({ shown }) =>
          h.text
            .props({
              adjustsFontSizeToFit: true,
              minimumFontScale: 0.6,
              numberOfLines: 1,
            })
            .children(
              h.text
                .style({ ...text.figure, color })
                .children(formatKcal(shown, language)),
              h.text
                .style({ ...text.caption, color: asideColor })
                .children(` ${aside}`)
            ),
      }),
      note !== null && line.children(note)
    );
};

/** The figures behind the ring: the goal, what was eaten, what was moved. */
export const RingTerms = <Msg>(
  h: Look<Msg>,
  {
    onActivity,
    onMeals,
    said,
  }: {
    readonly said: Said;
    readonly onActivity: Msg;
    readonly onMeals: Msg;
  }
) => {
  const { fill } = beside(h);
  const { language, ring, summary } = said;
  const { bonus, budget, eaten, moved, usual } = figuresOf(said);
  const count = summary.meals.length;
  const green = theme("dark").color.positiveText;

  return h.view
    .style({
      gap: ring.isMoved ? 4 : 8,
      ...fill,
      ...(h.reads.app.largeText && { alignSelf: "stretch" }),
    })
    .children(
      Term(h, {
        id: "goal",
        kcal: summary.budgetKcal,
        label: t(language, "home.ring.goalLabel", { kcal: budget }),
        name: t(language, "home.ring.goal"),
        onPress: onActivity,
      }),
      Term(h, {
        id: "eaten",
        kcal: summary.consumedKcal,
        label: t(language, "home.ring.eatenLabel", { kcal: eaten }),
        // A glass of wine noted as a snack is not a meal: this counts how many
        // times something was written down.
        name:
          count === 0
            ? t(language, "home.ring.eaten")
            : t(language, "home.ring.eatenTimes", { count }),
        onPress: onMeals,
      }),
      ring.isMoved &&
        Term(h, {
          aside: ring.isRaised ? `+${bonus} cal` : `/ ${usual} cal`,
          asideColor: ring.isRaised ? green : COLOR.inkDim,
          color: green,
          id: "moved",
          kcal: summary.activeDoneKcal,
          label: t(
            language,
            ring.isRaised
              ? "home.ring.movedRaisedLabel"
              : "home.ring.movedUsualLabel",
            { bonus, moved, usual }
          ),
          name: t(language, "home.ring.moved"),
          note: movedNote(said),
          onPress: onActivity,
        })
    );
};
