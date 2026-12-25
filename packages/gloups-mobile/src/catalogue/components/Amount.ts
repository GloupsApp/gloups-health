import type { Portion } from "@gloups/domain/rules/meal";
// How much of a product, and what that much brings.
import type { ProductView } from "@gloups/domain/rules/product";
import * as Arr from "effect/Array";

import { formatKcal } from "#format/format";
import { formatDecimal } from "#i18n/format";
import { t } from "#i18n/index";
import { Group } from "#kit/Group";
import { Icon, type IconName } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Eyebrow, Text } from "#kit/Text";
import { type Look, theme, type Tone } from "#kit/theme";

const Half = <Msg>(
  h: Look<Msg>,
  {
    icon,
    label,
    onPress,
  }: {
    readonly icon: IconName;
    readonly label: string;
    readonly onPress: Msg;
  }
) =>
  Tap(h, {
    hitSlop: { bottom: 4, top: 4 },
    id: icon,
    onPress: () => onPress,
  })
    .prop("accessibilityLabel", label)
    .style({
      alignItems: "center",
      height: 36,
      justifyContent: "center",
      width: 46,
    })
    .children(
      Icon({
        color: theme(h.reads.app.scheme).color.ink,
        name: icon,
        size: 16,
        weight: "bold",
      })
    );

/** One capsule, the figure between its two halves, and the portions people eat. */
export const HowMuch = <Msg>(
  h: Look<Msg>,
  {
    grams,
    onLess,
    onMore,
    onPick,
    portions,
  }: {
    readonly grams: number;
    readonly portions: ProductView["portions"];
    readonly onLess: Msg;
    readonly onMore: Msg;
    readonly onPick: (grams: number) => Msg;
  }
) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, font, radius, space } = theme(scheme);

  return Group(h)
    .style({ gap: space.md, padding: space.lg })
    .children(
      h.view
        .style({
          alignItems: "center",
          flexDirection: "row",
          gap: space.md,
          justifyContent: "space-between",
        })
        .children(
          Text(h, "bodyStrong")
            .style({ flexShrink: 1 })
            .children(t(language, "logging.productScreen.howMuch")),
          h.view
            .style({
              alignItems: "center",
              backgroundColor: color.surface,
              borderCurve: "continuous",
              borderRadius: 10,
              flexDirection: "row",
            })
            .children(
              Half(h, {
                icon: "minus",
                label: t(language, "logging.quantityEditor.less"),
                onPress: onLess,
              }),
              h.text
                .prop("accessibilityLiveRegion", "polite")
                .style({
                  ...font.rounded,
                  borderColor: color.line,
                  borderLeftWidth: hairline,
                  borderRightWidth: hairline,
                  color: color.ink,
                  fontSize: 17,
                  lineHeight: 36,
                  minWidth: 72,
                  paddingHorizontal: space.sm,
                  textAlign: "center",
                })
                .children(`${formatDecimal(grams, language)}\u00A0g`),
              Half(h, {
                icon: "plus",
                label: t(language, "logging.quantityEditor.more"),
                onPress: onMore,
              })
            )
        ),
      Arr.isReadonlyArrayNonEmpty(portions) &&
        h.view
          .style({ flexDirection: "row", flexWrap: "wrap", gap: space.sm })
          .children(
            Arr.map(portions, (portion) => {
              const active = portion.grams === grams;

              return Tap(h, {
                hitSlop: { bottom: 5, top: 5 },
                id: `portion:${portion.grams}`,
                onPress: () => onPick(portion.grams),
                state: { selected: active },
              })
                .key(String(portion.grams))
                .style({
                  alignItems: "center",
                  backgroundColor: active ? color.ink : color.surface,
                  borderRadius: radius.pill,
                  justifyContent: "center",
                  minHeight: 34,
                  paddingHorizontal: 14,
                })
                .children(
                  Text(h, "meta", active ? "card" : "inkOnSurface").children(
                    portion.label
                  )
                );
            })
          )
    );
};

interface Macro {
  readonly label: string;
  readonly grams: number;
  readonly dot: Tone;
  readonly ink: Tone;
}

/** The three macros of a portion, in the order the app tells them. */
export const macrosOf = <Msg>(
  h: Look<Msg>,
  { carbG, fatG, proteinG }: Portion
): readonly Macro[] => {
  const { language } = h.reads.app;

  return [
    {
      dot: "protein",
      grams: proteinG,
      ink: "proteinText",
      label: t(language, "logging.productScreen.protein"),
    },
    {
      dot: "carb",
      grams: carbG,
      ink: "carbText",
      label: t(language, "logging.productScreen.carbs"),
    },
    {
      dot: "fat",
      grams: fatG,
      ink: "fatText",
      label: t(language, "logging.productScreen.fat"),
    },
  ];
};

/** What this much of the product brings, line by line. */
export const Figures = <Msg>(
  h: Look<Msg>,
  { grams, portion }: { readonly grams: number; readonly portion: Portion }
) => {
  const { hairline, language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const macros = macrosOf(h, portion);

  return h.view.style({ gap: 6 }).children(
    Eyebrow(h)
      .style({ paddingHorizontal: space.lg })
      .children(
        t(language, "logging.productScreen.forGrams", {
          grams: formatDecimal(grams, language),
        })
      ),
    Group(h)
      .style({ paddingLeft: space.lg })
      .children(
        h.view
          .style({
            alignItems: "baseline",
            borderBottomColor: color.line,
            borderBottomWidth: hairline,
            flexDirection: "row",
            justifyContent: "space-between",
            paddingRight: space.lg,
            paddingVertical: space.md,
          })
          .children(
            Text(h, "body").children(
              t(language, "logging.addFoodSheet.fields.calories")
            ),
            h.view
              .style({
                alignItems: "baseline",
                flexDirection: "row",
                flexShrink: 1,
                gap: 4,
              })
              .children(
                Text(h, "figureLarge")
                  .props({
                    adjustsFontSizeToFit: true,
                    minimumFontScale: 0.6,
                    numberOfLines: 1,
                  })
                  .style({ flexShrink: 1 })
                  .children(formatKcal(portion.kcal, language)),
                Text(h, "meta", "inkSecondary").children("cal")
              )
          ),
        ...Arr.map(macros, ({ dot, grams: weight, ink, label }, at) =>
          h.view
            .key(dot)
            .style({
              alignItems: "center",
              borderBottomColor: color.line,
              borderBottomWidth: at === macros.length - 1 ? 0 : hairline,
              flexDirection: "row",
              gap: 10,
              minHeight: 44,
              paddingRight: space.lg,
            })
            .children(
              h.view.style({
                backgroundColor: color[dot],
                borderRadius: 4,
                height: 8,
                width: 8,
              }),
              Text(h, "body").style({ flex: 1 }).children(label),
              Text(h, "bodyStrong", ink).children(
                `${formatDecimal(weight, language)}\u00A0g`
              )
            )
        )
      )
  );
};
