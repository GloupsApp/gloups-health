import { ActivityIndicator } from "@effect/ui-native/kit/ActivityIndicator";
import type { CoachPlate } from "@gloups/domain/Ai/CoachVoice";
import * as Arr from "effect/Array";

import { formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { DishArt } from "#kit/DishArt";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { BUBBLE_RADIUS } from "./Said.ts";

/** The portions an answer gives, as a list rather than a sentence, noted in one press. */
export const PlateCard = <Msg>(
  h: Look<Msg>,
  {
    busy,
    noted,
    onNote,
    plate,
  }: {
    readonly plate: CoachPlate;
    /** It is in the journal: there is nothing left to press. */
    readonly noted: boolean;
    /** It is on its way there. */
    readonly busy: boolean;
    readonly onNote: Msg;
  }
) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, font } = theme(scheme);
  const separator = { borderTopColor: color.line, borderTopWidth: hairline };
  const kcal = formatKcal(plate.totalKcal, language);
  const note = t(language, "planning.coach.plate.note");

  return h.view
    .style({
      backgroundColor: color.card,
      borderRadius: BUBBLE_RADIUS,
      overflow: "hidden",
    })
    .children(
      h.view
        .props({
          accessibilityLabel: t(language, "planning.coach.plate.a11y", {
            kcal,
            protein: plate.proteinG,
            title: plate.title,
          }),
          accessible: true,
        })
        .style({
          alignItems: "center",
          flexDirection: "row",
          gap: 12,
          padding: 12,
        })
        .children(
          DishArt(h, { radius: 12, size: 48, title: plate.title }),
          h.view.style({ flex: 1 }).children(
            Text(h, "bodyStrong").children(plate.title),
            Text(h, "caption", "inkSecondary").children(
              t(language, "planning.coach.plate.figures", {
                kcal,
                protein: plate.proteinG,
              })
            )
          )
        ),
      Arr.map(plate.items, ({ name, quantity }, index) =>
        h.view
          .key(`${index}-${name}`)
          .props({
            accessibilityLabel: `${name}, ${quantity}`,
            accessible: true,
          })
          .style({
            ...separator,
            flexDirection: "row",
            gap: 12,
            justifyContent: "space-between",
            marginLeft: 12,
            paddingRight: 12,
            paddingVertical: 9,
          })
          .children(
            Text(h, "label")
              .style({ ...font.body, flex: 1 })
              .children(name),
            Text(h, "label", "inkSecondary").style(font.body).children(quantity)
          )
      ),
      !noted &&
        Tap(h, {
          dim: false,
          disabled: busy,
          haptic: true,
          id: "note",
          onPress: onNote,
          state: { busy },
        })
          .key("note")
          .prop("accessibilityLabel", note)
          .style({
            ...separator,
            alignItems: "center",
            flexDirection: "row",
            gap: 8,
            minHeight: 46,
            paddingHorizontal: 12,
          })
          .children(
            Text(h, "label", "accentText")
              .style({ ...font.bodyHeavy, flex: 1 })
              .children(note),
            busy
              ? ActivityIndicator(h, { props: { color: color.accentText } })
              : Icon({
                  color: color.accentText,
                  name: "plus",
                  size: 15,
                  weight: "bold",
                })
          )
    );
};
