import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";

import { formatCalories } from "#format/format";
import { t } from "#i18n/index";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

/** What this person logs again and again, pinned or simply repeated. */
export interface RowHabit {
  readonly id: string;
  readonly favorite: boolean;
  readonly title: string;
  /** Its portion, or how often it comes back. */
  readonly detail: string;
  readonly totalKcal: number;
}

/** A meal already agreed, logged again in one press: no model needed. */
export const HabitRow = <Msg>(
  h: Look<Msg>,
  {
    divider,
    habit,
    logging,
    onLog,
  }: {
    readonly habit: RowHabit;
    /** Draws a line above it: for every row but the first. */
    readonly divider: boolean;
    /** The id of the habit on its way, null for none: one goes at a time. */
    readonly logging: string | null;
    readonly onLog: Msg;
  }
) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const mine = logging === habit.id;

  return Tap(h, {
    dim: !mine,
    disabled: logging !== null,
    id: `habit:${habit.id}`,
    onPress: onLog,
    state: { busy: mine },
  })
    .prop(
      "accessibilityLabel",
      t(language, "logging.log.again", { title: habit.title })
    )
    .style({
      alignItems: "center",
      borderTopColor: color.line,
      borderTopWidth: divider ? hairline : 0,
      flexDirection: "row",
      gap: 10,
      minHeight: 52,
      paddingRight: space.lg,
      paddingVertical: 10,
    })
    .children(
      Icon({
        color: habit.favorite ? color.accent : color.inkSecondary,
        name: habit.favorite ? "star" : "clock",
        size: 16,
        solid: habit.favorite,
        weight: "light",
      }),
      h.view
        .style({ flex: 1, minWidth: 0 })
        .children(
          Text(h, "body").children(habit.title),
          Text(h, "caption", "inkSecondary").children(habit.detail)
        ),
      mine
        ? ActivityIndicator(h, { props: { color: color.accentText } })
        : Text(h, "body", "inkSecondary").children(
            formatCalories(habit.totalKcal, language)
          )
    );
};
