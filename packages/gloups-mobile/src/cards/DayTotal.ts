import { formatCalories, formatKcal } from "#format/format";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

/** A day's total means nothing alone: what it was measured against comes with it. */
export const DayTotal = <Msg>(
  h: Look<Msg>,
  {
    objective,
    total,
  }: {
    readonly total: number;
    /** Unknown for a day before the profile was filled in. */
    readonly objective?: number | undefined;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { color } = theme(scheme);
  const figure = Text(h, "meta", "inkTertiary");

  return objective === undefined
    ? figure.children(formatCalories(total, language))
    : h.view
        .style({ alignItems: "center", flexDirection: "row", gap: 7 })
        .children(
          h.view.style({
            backgroundColor: total > objective ? color.accent : color.positive,
            borderRadius: 999,
            height: 8,
            width: 8,
          }),
          figure.children(
            `${formatKcal(total, language)} / ${formatCalories(objective, language)}`
          )
        );
};
