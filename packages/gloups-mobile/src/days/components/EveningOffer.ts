import type { DaySummary } from "@gloups/domain/rules/day";

import { formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { bannerStyle, Lines } from "./Banner.ts";

/** One row toward the kitchen, while the evening is still a question. */
export const EveningOffer = <Msg>(
  h: Look<Msg>,
  { onSee, summary }: { readonly summary: DaySummary; readonly onSee: Msg }
) => {
  const { language, scheme } = h.reads.app;
  const { color } = theme(scheme);

  return Tap(h, { id: "evening", onPress: onSee })
    .prop("accessibilityLabel", t(language, "home.today.evening.label"))
    .style({ ...bannerStyle(h), minHeight: 64 })
    .children(
      h.view
        .style({
          alignItems: "center",
          backgroundColor: color.accent,
          borderRadius: 8,
          height: 30,
          justifyContent: "center",
          width: 30,
        })
        .children(
          Icon({ color: color.onPrimary, name: "forkKnife", size: 16 })
        ),
      Lines(h, {
        body: t(language, "home.today.evening.body", {
          kcal: formatKcal(summary.remainingKcal, language),
        }),
        title: t(language, "home.today.evening.title"),
      }),
      Text(h, "meta", "accentText").children(
        t(language, "home.today.evening.see")
      ),
      Icon({
        color: color.inkTertiary,
        name: "chevron",
        size: 13,
        weight: "bold",
      })
    );
};
