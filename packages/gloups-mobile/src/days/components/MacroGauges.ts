import type { DaySummary } from "@gloups/domain/rules/day";
import { ring as COLOR } from "@gloups/ui/tokens";
import * as Arr from "effect/Array";

import { formatKcal } from "#format/format";
import { type Macro, type MacroKey, MACROS } from "#format/macros";
import { t } from "#i18n/index";
import { AnimatedNumber } from "#kit/AnimatedNumber";
import { Tap } from "#kit/Tap";
import { type Look, theme } from "#kit/theme";

import { partOf } from "../ring.ts";

const Gauge = <Msg>(
  h: Look<Msg>,
  {
    macro: { key, label, short },
    onPress,
    summary,
  }: {
    readonly macro: Macro;
    readonly summary: DaySummary;
    readonly onPress: Msg;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { font, text } = theme(scheme);
  const { consumedG, targetG } = summary[key];
  // A full gauge cannot say how far past it went: the figure turns heavy.
  const isPast = targetG > 0 && Math.round(consumedG) > Math.round(targetG);
  const small = {
    ...text.caption,
    color: COLOR.inkDim,
    fontSize: 12,
    lineHeight: 16,
  };
  const bar = { borderRadius: 3, height: 5 };

  return Tap(h, { id: `macro:${key}`, onPress })
    .prop(
      "accessibilityLabel",
      t(
        language,
        isPast ? "home.ring.macroLabelOver" : "home.ring.macroLabel",
        {
          consumed: Math.round(consumedG),
          label: label(language),
          target: Math.round(targetG),
        }
      )
    )
    .style({ flex: 1, gap: 4, justifyContent: "center", minHeight: 44 })
    .children(
      h.text
        .props({ maxFontSizeMultiplier: 1.3, numberOfLines: 1 })
        .style(small)
        .children(key === "fiber" ? label(language) : `${short(language)}.`),
      h.view
        .style({ ...bar, backgroundColor: COLOR.line, overflow: "hidden" })
        .children(
          h.view.style({
            ...bar,
            backgroundColor: theme("dark").color[key],
            width: `${partOf({ part: consumedG, whole: targetG }) * 100}%`,
          })
        ),
      AnimatedNumber(h, {
        key,
        props: { value: consumedG },
        view: ({ shown }) =>
          h.text
            .props({
              adjustsFontSizeToFit: true,
              maxFontSizeMultiplier: 1.3,
              minimumFontScale: 0.6,
              numberOfLines: 1,
            })
            .style(small)
            .children(
              h.text
                .style({
                  ...(isPast ? font.displayHeavy : font.bodyHeavy),
                  color: COLOR.ink,
                })
                .children(formatKcal(shown, language)),
              `/${formatKcal(targetG, language)} g`
            ),
      })
    );
};

/** One line, a thin gauge a macro: rings would take twice the room. */
export const MacroGauges = <Msg>(
  h: Look<Msg>,
  {
    onMacro,
    summary,
  }: {
    readonly summary: DaySummary;
    readonly onMacro: (key: MacroKey) => Msg;
  }
) =>
  h.view
    .style({
      flexDirection: "row",
      gap: theme(h.reads.app.scheme).space.md,
    })
    .children(
      Arr.map(MACROS, (macro) =>
        Gauge(h, { macro, onPress: onMacro(macro.key), summary })
      )
    );
