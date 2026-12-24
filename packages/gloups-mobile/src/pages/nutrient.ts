import * as Native from "@effect/ui-native/Native";
import type { Language } from "@gloups/domain/rules/language";
import {
  type NutrientFinding,
  NutrientKey,
} from "@gloups/domain/rules/nutrient-levels";
import type { ProductView } from "@gloups/domain/rules/product";
import * as Arr from "effect/Array";
import * as Num from "effect/Number";
import * as Option from "effect/Option";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Schema from "effect/Schema";
import * as Command from "effect/ui/Command";
import * as Router from "effect/ui/Router";
import * as UiSchema from "effect/ui/UiSchema";

import { Ambient } from "#ambient/components/Ambient";
import { ReadProduct } from "#catalogue/queries/ReadProduct";
import { ShownProduct } from "#catalogue/ShownProduct";
import { NUTRIENT_SCALE } from "#format/nutrients";
import { formatDecimal } from "#i18n/format";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Scroll } from "#kit/Scroll";
import { Sheet } from "#kit/Sheet";
import { Tap } from "#kit/Tap";
import { Eyebrow, Heading, Text } from "#kit/Text";
import { type Look, theme, type Tone } from "#kit/theme";

import { AppRoute } from "../routes.ts";

const Message = UiSchema.TaggedEnum({
  PressedClose: {},
  PressedScale: {},
});

const THUMB = 22;
const KCAL_PER_G_PROTEIN = 4;

const TONE_TEXT: Readonly<Record<NutrientFinding["tone"], Tone>> = {
  bad: "danger",
  good: "positiveText",
  watch: "accentText",
};

/** Good to have: the upper levels read as a source and as rich. */
const isBeneficial = (key: NutrientKey) => key === "fiber" || key === "protein";

type Level = "low" | "moderate" | "high" | "source" | "rich";

const LEVELS: readonly Level[] = ["low", "moderate", "high"];
const BENEFICIAL_LEVELS: readonly Level[] = ["low", "source", "rich"];

const levelOf = ({ key, level }: NutrientFinding): Level =>
  isBeneficial(key) && level !== "low"
    ? level === "high"
      ? "rich"
      : "source"
    : level;

/** Where the marks come from. */
const thresholdsOf = (key: NutrientKey) => {
  if (isBeneficial(key)) {
    return "details.nutrient.thresholdsBeneficial";
  }

  return key === "energy"
    ? "details.nutrient.thresholdsEnergy"
    : "details.nutrient.thresholdsFsa";
};

interface Band {
  readonly fill: Tone;
  /** Of the whole scale, from 0 to 1. */
  readonly share: number;
  readonly word: string;
}

/** Below the low mark, between the marks, and past the high one. */
const bandsOf = (
  key: NutrientKey,
  { language, span }: { readonly language: Language; readonly span: number }
): readonly Band[] => {
  const { high, low } = NUTRIENT_SCALE[key];
  const beneficial = isBeneficial(key);
  const shares = [low / span, (high - low) / span, 1 - high / span];
  const fills: readonly Tone[] = beneficial
    ? ["track", "accent", "positive"]
    : ["positive", "accent", "danger"];

  return Arr.zipWith(
    Arr.zip(shares, fills),
    beneficial ? BENEFICIAL_LEVELS : LEVELS,
    ([share, fill], level) => ({
      fill,
      share,
      // Too little of a good thing is no level of it.
      word:
        beneficial && level === "low"
          ? ""
          : t(language, `details.nutrient.level.${level}`),
    })
  );
};

/** Where the figure is on its scale: protein is weighed, and judged by its share of the energy. */
const placeOf = (
  { key, value }: NutrientFinding,
  { kcalPer100 }: Pick<ProductView, "kcalPer100">
): number =>
  NUTRIENT_SCALE[key].unit === "energyShare" && kcalPer100 > 0
    ? ((value * KCAL_PER_G_PROTEIN) / kcalPer100) * 100
    : value;

/** The figure, its level, and where it falls between the marks. */
const Scale = <Msg>(
  h: Look<Msg>,
  {
    finding,
    product,
  }: { readonly finding: NutrientFinding; readonly product: ProductView }
) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, radius, space } = theme(scheme);
  const { key } = finding;
  const { high, low, unit: scaleUnit } = NUTRIENT_SCALE[key];
  const isEnergy = key === "energy";
  const word = t(language, `details.nutrient.level.${levelOf(finding)}`);
  const count = Num.round(finding.value, 1);
  const value = formatDecimal(count, language);
  // Half again the upper mark, so that a product past it still shows.
  const span = high * 1.5;
  const at = Math.min(1, placeOf(finding, product) / span);
  const bands = bandsOf(key, { language, span });
  const mark = (figure: number) =>
    `${formatDecimal(figure, language)}\u00A0${scaleUnit === "energyShare" ? "%" : scaleUnit}`;
  const small = Text(h, "caption", "inkSecondary").style({ fontSize: 12 });

  return Group(h)
    .props({
      accessibilityLabel: t(language, "details.nutrient.summaryLabel", {
        high: formatDecimal(high, language),
        level: word,
        low: formatDecimal(low, language),
        scaleUnit:
          scaleUnit === "energyShare"
            ? t(language, "details.nutrient.energyShare")
            : scaleUnit,
        unit: t(
          language,
          isEnergy ? "details.nutrient.calories" : "details.nutrient.grams",
          { count }
        ),
        value,
      }),
      accessible: true,
    })
    .style({ marginTop: space.md, padding: space.lg })
    .children(
      h.view
        .style({
          alignItems: "flex-start",
          flexDirection: "row",
          gap: 12,
          justifyContent: "space-between",
        })
        .children(
          h.view.style({ flexShrink: 1 }).children(
            Text(h, "figureLarge")
              .props({
                adjustsFontSizeToFit: true,
                minimumFontScale: 0.6,
                numberOfLines: 1,
              })
              .children(`${value} ${isEnergy ? "cal" : "g"}`),
            Text(h, "caption", "inkSecondary").children(
              t(language, "details.nutrient.per100g")
            )
          ),
          h.view
            .style({
              backgroundColor: color.surface,
              borderRadius: radius.pill,
              paddingHorizontal: 11,
              paddingVertical: 5,
            })
            .children(Text(h, "meta", TONE_TEXT[finding.tone]).children(word))
        ),
      h.view
        .style({ height: THUMB, justifyContent: "center", marginTop: 22 })
        .children(
          h.view
            .style({
              borderRadius: 4,
              flexDirection: "row",
              height: 8,
              overflow: "hidden",
            })
            .children(
              Arr.map(bands, ({ fill, share }) =>
                h.view.key(fill).style({
                  backgroundColor: color[fill],
                  width: `${share * 100}%`,
                })
              )
            ),
          h.view.style({
            backgroundColor: color.card,
            borderColor: color.line,
            borderRadius: THUMB / 2,
            borderWidth: hairline,
            height: THUMB,
            left: `${at * 100}%`,
            marginLeft: -THUMB / 2,
            position: "absolute",
            shadowColor: "#000000",
            shadowOffset: { height: 1, width: 0 },
            shadowOpacity: 0.25,
            shadowRadius: 3,
            width: THUMB,
          })
        ),
      h.view.style({ height: 18, marginTop: 6 }).children(
        Arr.map([low, high], (figure) =>
          small
            .key(String(figure))
            .style({
              left: `${(figure / span) * 100}%`,
              position: "absolute",
              transform: [{ translateX: "-50%" }],
            })
            .children(mark(figure))
        )
      ),
      h.view.style({ flexDirection: "row", marginTop: 2 }).children(
        Arr.map(bands, ({ fill, share, word: name }) =>
          small
            .key(fill)
            .style({ textAlign: "center", width: `${share * 100}%` })
            .children(name)
        )
      )
    );
};

/**
 * Why a nutrient was called high or low, with the two marks it was judged on
 * and where the product falls between them.
 */
export const NutrientPage = Native.component({
  name: "NutrientPage",
  props: Schema.Struct(AppRoute.routes.Nutrient.params),
  model: Schema.Struct({ explained: Schema.Boolean }),
  message: Message,
  reads: { app: Ambient, barcode: ShownProduct },
  queries: {
    product: {
      args: ({ reads }) =>
        reads.barcode === null
          ? undefined
          : { barcode: reads.barcode, language: reads.app.language },
      query: ReadProduct,
    },
  },
}).make({
  init: () => ({ explained: false }),
  update: {
    PressedClose: ($) => $.run(Router.Back.make({}).pipe(Command.asNoop)),
    PressedScale: ($) => $.evolve({ explained: (was) => !was }),
  },
  view: (h, { explained }) => {
    const { language, scheme } = h.reads.app;
    const { color, font, space } = theme(scheme);
    const onClose = Message.PressedClose();
    const shown = Option.gen(function* () {
      const product = yield* AsyncResult.value(h.queries.product);
      const finding = yield* Arr.findFirst(
        product.nutrients,
        ({ key }) => key === h.props.key
      );

      return { finding, product };
    });

    if (Option.isNone(shown)) {
      return h.view
        .style({
          alignItems: "center",
          backgroundColor: color.background,
          flex: 1,
          gap: 16,
          justifyContent: "center",
          padding: 30,
        })
        .children(
          Text(h, "body", "inkSecondary")
            .style({ textAlign: "center" })
            .children(t(language, "details.nutrient.missing")),
          Button(h, {
            id: "close",
            label: t(language, "common.close"),
            onPress: onClose,
            size: "compact",
            variant: "secondary",
          })
        );
    }

    const { finding, product } = shown.value;
    const { key } = finding;
    const question = t(
      language,
      isBeneficial(key)
        ? "details.nutrient.officialThresholds"
        : "details.nutrient.scale"
    );

    return Sheet(h, {
      children: Scroll(h, { sheet: true }).children(
        h.view
          .style({ paddingHorizontal: space.xs })
          .children(
            Text(h, "caption", "inkSecondary")
              .prop("numberOfLines", 1)
              .children(product.name),
            Heading(h, "title").children(
              t(language, `details.nutrients.label.${key}`)
            )
          ),
        Scale(h, shown.value),
        Text(h, "caption", "inkSecondary")
          .style({ marginHorizontal: space.lg, marginTop: 6 })
          .children(t(language, "details.nutrient.source")),
        Eyebrow(h)
          .style({
            marginBottom: 6,
            marginHorizontal: space.lg,
            marginTop: space.xl,
          })
          .children(t(language, "details.nutrient.why")),
        Group(h)
          .style({ padding: space.lg })
          .children(
            Text(h, "body").children(
              t(language, `details.nutrients.what.${key}`)
            )
          ),
        Group(h)
          .style({ marginTop: space.md, paddingHorizontal: space.lg })
          .children(
            Tap(h, {
              dim: false,
              id: "scale",
              onPress: Message.PressedScale(),
              state: { expanded: explained },
            })
              .prop("accessibilityLabel", question)
              .style({
                alignItems: "center",
                flexDirection: "row",
                gap: 10,
                minHeight: 48,
              })
              .children(
                Text(h, "body").style({ flex: 1 }).children(question),
                h.view
                  .style({
                    transform: [{ rotate: explained ? "90deg" : "0deg" }],
                  })
                  .children(
                    Icon({
                      color: color.inkTertiary,
                      name: "chevron",
                      size: 14,
                      weight: "bold",
                    })
                  )
              ),
            explained &&
              Text(h, "label", "inkSecondary")
                .style({ ...font.body, paddingBottom: 14 })
                .children(t(language, thresholdsOf(key)))
          )
      ),
      onClose,
    });
  },
});
