import type { CoachMeal } from "@gloups/domain/Ai/CoachActions";

import { formatCalories } from "#format/format";
import { t } from "#i18n/index";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { BUBBLE_RADIUS } from "./Said.ts";

const LINES = {
  fixed: "fixed",
  logged: "added",
  removed: "removed",
} as const satisfies Record<CoachMeal["action"], string>;

/** A meal the coach added, put right or took out, with the way back for one it added. */
export const TouchedMeal = <Msg>(
  h: Look<Msg>,
  {
    gone,
    id,
    meal,
    onOpen,
    onUndo,
  }: {
    /** Its own among those of the turn, where a meal may come twice. */
    readonly id: string;
    readonly meal: CoachMeal;
    /** It is not in the journal any more. */
    readonly gone: boolean;
    readonly onOpen: Msg;
    readonly onUndo: Msg;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { color, font } = theme(scheme);
  const { action, title, totalKcal } = meal;

  return h.view
    .style({
      alignItems: "center",
      backgroundColor: color.card,
      borderRadius: BUBBLE_RADIUS,
      flexDirection: "row",
      gap: 10,
      paddingLeft: 12,
      paddingRight: 4,
      paddingVertical: 4,
    })
    .children(
      Tap(h, {
        dim: false,
        disabled: gone,
        id: `view-${id}`,
        onPress: onOpen,
      })
        .prop(
          "accessibilityLabel",
          gone
            ? t(language, "planning.coach.meal.removed", { title })
            : t(language, "planning.coach.meal.viewA11y", { title })
        )
        .style({
          alignItems: "center",
          flex: 1,
          flexDirection: "row",
          gap: 10,
          minHeight: 44,
        })
        .children(
          h.view
            .style({
              alignItems: "center",
              backgroundColor: gone ? color.track : color.positive,
              borderRadius: 999,
              height: 24,
              justifyContent: "center",
              width: 24,
            })
            .children(
              Icon({
                color: gone ? color.inkSecondary : color.onPrimary,
                name: gone ? "close" : "check",
                size: 13,
                weight: "bold",
              })
            ),
          h.view.style({ flex: 1 }).children(
            Text(h, "label", gone ? "inkSecondary" : "ink")
              .style(font.bodyHeavy)
              .children(
                t(
                  language,
                  `planning.coach.meal.${gone ? "removed" : LINES[action]}`,
                  { title }
                )
              ),
            !gone &&
              Text(h, "caption", "inkSecondary").children(
                formatCalories(totalKcal, language)
              )
          )
        ),
      action === "logged" &&
        !gone &&
        Tap(h, { id: `undo-${id}`, onPress: onUndo })
          .prop(
            "accessibilityLabel",
            t(language, "planning.coach.meal.undoA11y", { title })
          )
          .style({
            alignItems: "center",
            justifyContent: "center",
            minHeight: 44,
            paddingHorizontal: 12,
          })
          .children(
            Text(h, "label", "accentText").children(
              t(language, "planning.coach.meal.undo")
            )
          )
    );
};
