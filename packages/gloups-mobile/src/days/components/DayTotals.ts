import type { DaySummary } from "@gloups/domain/rules/day";
import * as Arr from "effect/Array";

import { formatKcal } from "#format/format";
import { MACROS } from "#format/macros";
import { t } from "#i18n/index";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { partOf } from "../ring.ts";

/** What a past day added up to, against its goal, cut by macro. */
export const DayTotals = <Msg>(h: Look<Msg>, summary: DaySummary) => {
  const { language, scheme } = h.reads.app;
  const { color, radius, space, text } = theme(scheme);
  const { budgetKcal, consumedKcal, remainingKcal } = summary;
  const isOver = remainingKcal < 0;
  const budget = formatKcal(budgetKcal, language);
  const eaten = formatKcal(consumedKcal, language);
  const over = formatKcal(-remainingKcal, language);
  // Against the goal, or what was eaten once that is more.
  const whole = Math.max(budgetKcal, consumedKcal);

  return h.view
    .props({
      accessibilityLabel: isOver
        ? t(language, "details.day.eatenLabelOver", { budget, eaten, over })
        : t(language, "details.day.eatenLabel", { budget, eaten }),
      accessible: true,
    })
    .style({
      backgroundColor: color.card,
      borderRadius: radius.card,
      gap: space.sm,
      marginHorizontal: space.screen,
      padding: space.lg,
    })
    .children(
      h.view
        // What does not fit goes under, rather than breaking a word.
        .style({
          alignItems: "baseline",
          columnGap: space.sm,
          flexDirection: "row",
          flexWrap: "wrap",
        })
        .children(
          h.text
            .props({
              adjustsFontSizeToFit: true,
              minimumFontScale: 0.6,
              numberOfLines: 1,
            })
            .style({
              ...text.figure,
              color: color.ink,
              flexShrink: 1,
              fontSize: 24,
              lineHeight: 30,
            })
            .children(eaten),
          Text(h, "body", "inkSecondary")
            .style({ flexGrow: 1 })
            .children(t(language, "details.day.eaten")),
          Text(h, "caption", "inkSecondary").children(
            isOver
              ? t(language, "details.day.ofOver", { budget, over })
              : t(language, "details.day.of", { budget })
          )
        ),
      h.view
        .style({
          backgroundColor: color.surface,
          borderRadius: 4,
          flexDirection: "row",
          height: 8,
          overflow: "hidden",
        })
        .children(
          Arr.map(
            MACROS,
            ({ kcalPerG, key }) =>
              kcalPerG !== null &&
              h.view.key(key).style({
                backgroundColor: color[key],
                width: `${partOf({ part: summary[key].consumedG * kcalPerG, whole }) * 100}%`,
              })
          )
        )
    );
};
