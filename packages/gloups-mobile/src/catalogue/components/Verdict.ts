// What Gloups makes of a packaged product: the mark, then every reason for it,
// faults first. A row that stands on a nutrient opens the scale it was judged
// on: a level nobody can check is a level nobody should trust.
import type { NutrientKey } from "@gloups/domain/rules/nutrient-levels";
import type { ProductView } from "@gloups/domain/rules/product";
import * as Arr from "effect/Array";
import * as Str from "effect/String";

import { SourcesLink } from "#cards/SourcesLink";
import { productRows, type Row as Reason } from "#format/nutrients";
import { t } from "#i18n/index";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Eyebrow, Text } from "#kit/Text";
import { type Look, theme, type Tone } from "#kit/theme";

import { BAND_TEXT } from "../product.ts";
import { Row } from "./Rows.ts";
import { ScoreRing } from "./Score.ts";

/** Red against, amber to watch, green in favour: as a dot, and as words. */
const TONES: Readonly<
  Record<Reason["tone"], { readonly dot: Tone; readonly ink: Tone }>
> = {
  bad: { dot: "danger", ink: "danger" },
  good: { dot: "positive", ink: "positiveText" },
  watch: { dot: "accent", ink: "accentText" },
};

const Reasons = <Msg>(
  h: Look<Msg>,
  {
    onNutrient,
    rows,
    title,
  }: {
    readonly rows: readonly Reason[];
    readonly title: string;
    readonly onNutrient: (key: NutrientKey) => Msg;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);

  return h.view.style({ gap: 6 }).children(
    Eyebrow(h).style({ paddingHorizontal: space.lg }).children(title),
    Group(h).children(
      Arr.map(
        rows,
        ({ detail, key, level, nutrient, title: name, tone }, at) => {
          const { dot, ink } = TONES[tone];
          const row = Row(h, {
            caption: detail,
            dim: false,
            disabled: nutrient === null,
            end: h.view
              .style({
                alignItems: "center",
                flexDirection: "row",
                gap: space.sm,
              })
              .children(
                h.view
                  .style({
                    // Two digits of alpha: a pale wash of the dot's own colour.
                    backgroundColor: `${color[dot]}26`,
                    borderRadius: radius.pill,
                    paddingHorizontal: 9,
                    paddingVertical: 3,
                  })
                  .children(Text(h, "meta", ink).children(level)),
                nutrient !== null &&
                  Icon({
                    color: color.inkTertiary,
                    name: "chevron",
                    size: 13,
                    weight: "bold",
                  })
              ),
            id: `reason:${key}`,
            last: at === rows.length - 1,
            lead: h.view.style({
              backgroundColor: color[dot],
              borderRadius: 4,
              height: 8,
              width: 8,
            }),
            minHeight: 52,
            onPress: () =>
              nutrient === null ? undefined : onNutrient(nutrient),
            title: name,
          }).key(key);

          return nutrient === null
            ? row.prop("role", "none")
            : row.prop(
                "accessibilityLabel",
                t(language, "logging.productVerdict.learnMore", { title: name })
              );
        }
      )
    )
  );
};

const NoScore = <Msg>(h: Look<Msg>) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return Group(h)
    .style({ gap: 4, padding: space.lg })
    .children(
      Text(h, "bodyStrong").children(
        t(language, "logging.productVerdict.noScoreTitle")
      ),
      Text(h, "caption", "inkSecondary").children(
        t(language, "logging.productVerdict.noScoreBody")
      )
    );
};

const Mark = <Msg>(
  h: Look<Msg>,
  {
    against,
    inFavour,
    score,
  }: {
    readonly score: NonNullable<ProductView["score"]>;
    readonly against: number;
    readonly inFavour: number;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);

  return h.view.style({ gap: space.sm }).children(
    Group(h)
      .style({
        alignItems: "center",
        flexDirection: "row",
        gap: space.lg,
        padding: space.lg,
      })
      .children(
        ScoreRing(h, { fontSize: 26, score, size: 68, stroke: 7 }),
        h.view.style({ flex: 1, gap: 2 }).children(
          Text(h, "heading", BAND_TEXT[score.band])
            .props({
              adjustsFontSizeToFit: true,
              minimumFontScale: 0.6,
              numberOfLines: 1,
            })
            .children(t(language, `logging.product.band.${score.band}`)),
          Text(h, "caption", "inkSecondary").children(
            t(language, "logging.productVerdict.summary", {
              negative: t(language, "logging.productVerdict.negative", {
                count: against,
              }),
              positive: t(language, "logging.productVerdict.positive", {
                count: inFavour,
              }),
            })
          )
        )
      ),
    score.cappedBy !== null &&
      Text(h, "caption", "inkSecondary")
        .style({ paddingHorizontal: space.lg })
        .children(
          t(language, "logging.productVerdict.capped", {
            additive: Str.toUpperCase(score.cappedBy),
          })
        )
  );
};

export const Verdict = <Msg>(
  h: Look<Msg>,
  {
    onNutrient,
    product,
  }: {
    readonly product: ProductView;
    readonly onNutrient: (key: NutrientKey) => Msg;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const rows = productRows(product, language);
  const against = Arr.filter(rows, ({ tone }) => tone !== "good");
  const inFavour = Arr.filter(rows, ({ tone }) => tone === "good");
  const { ingredients, score } = product;

  return h.view.style({ gap: 22 }).children(
    score === null
      ? NoScore(h)
      : Mark(h, {
          against: against.length,
          inFavour: inFavour.length,
          score,
        }),
    // Its processing and its additives open nothing of their own.
    h.view
      .style({ marginTop: -14, paddingHorizontal: space.lg })
      .children(SourcesLink(h, { props: { look: "line" } })),
    Arr.isArrayNonEmpty(against) &&
      Reasons(h, {
        onNutrient,
        rows: against,
        title: t(language, "logging.productVerdict.negatives"),
      }),
    Arr.isArrayNonEmpty(inFavour) &&
      Reasons(h, {
        onNutrient,
        rows: inFavour,
        title: t(language, "logging.productVerdict.positives"),
      }),
    ingredients !== null &&
      h.view.style({ gap: 6 }).children(
        Eyebrow(h)
          .style({ paddingHorizontal: space.lg })
          .children(t(language, "logging.productVerdict.ingredients")),
        Group(h)
          .style({ padding: space.lg })
          .children(Text(h, "caption", "inkSecondary").children(ingredients))
      )
  );
};
