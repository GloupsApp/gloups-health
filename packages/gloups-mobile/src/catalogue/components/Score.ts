import type { Language } from "@gloups/domain/rules/language";
import type { ProductScore } from "@gloups/domain/rules/product-score";

import { ScoreGauge } from "#drawings/ScoreGauge";
import { t } from "#i18n/index";
import { type Look, theme, type Tone } from "#kit/theme";

import { BAND_FILL, BAND_ON_FILL } from "../product.ts";

type Score = ProductScore | null;

const labelOf = (score: Score, language: Language): string =>
  score === null
    ? t(language, "logging.productVerdict.noScore")
    : t(language, "logging.productVerdict.scoreLabel", {
        band: t(language, `logging.product.band.${score.band}`),
        value: score.value,
      });

const figureOf = (score: Score): string => String(score?.value ?? "?");

/** The score in its ring, the arc as long as the mark. */
export const ScoreRing = <Msg>(
  h: Look<Msg>,
  {
    fontSize,
    score,
    size,
    stroke,
  }: {
    readonly score: Score;
    readonly size: number;
    readonly stroke: number;
    readonly fontSize: number;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { color, font } = theme(scheme);

  return h.view
    .props({
      accessibilityLabel: labelOf(score, language),
      accessible: true,
    })
    .style({
      alignItems: "center",
      height: size,
      justifyContent: "center",
      width: size,
    })
    .children(
      h.view.style({ position: "absolute" }).children(
        ScoreGauge(h, {
          fallback: () => h.view,
          props: {
            color: color[score === null ? "track" : BAND_FILL[score.band]],
            size,
            stroke,
            value: score?.value ?? null,
          },
        })
      ),
      h.text
        .prop("maxFontSizeMultiplier", 1)
        .style({
          ...font.rounded,
          color: color[score === null ? "inkSecondary" : "ink"],
          fontSize,
        })
        .children(figureOf(score))
    );
};

/** A few characters on a capsule: a mark, or the letter of a Nutri-Score. */
export const Badge = <Msg>(
  h: Look<Msg>,
  {
    fill,
    ink,
    text,
  }: { readonly fill: Tone; readonly ink: Tone; readonly text: string }
) => {
  const { color, font, radius } = theme(h.reads.app.scheme);

  return h.view
    .style({
      alignItems: "center",
      backgroundColor: color[fill],
      borderRadius: radius.pill,
      justifyContent: "center",
      minWidth: 34,
      paddingHorizontal: 8,
      paddingVertical: 3,
    })
    .children(
      h.text
        .style({
          ...font.rounded,
          color: color[ink],
          fontSize: 13,
          lineHeight: 18,
        })
        .children(text)
    );
};

/** The score alone, on the colour of its band. */
export const ScoreBadge = <Msg>(h: Look<Msg>, score: Score) =>
  Badge(h, {
    fill: score === null ? "surface" : BAND_FILL[score.band],
    ink: score === null ? "inkSecondary" : BAND_ON_FILL[score.band],
    text: figureOf(score),
  });
