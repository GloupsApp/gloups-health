import { Image } from "@effect/ui-native/kit/Image";
import type { ProductView } from "@gloups/domain/rules/product";
import type { ProductScore } from "@gloups/domain/rules/product-score";

import { formatKcal } from "#format/format";
import { t } from "#i18n/index";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme, type Tone } from "#kit/theme";

import { expo } from "../../../app.json";
import { PICTURE } from "../../cards/MealRow.ts";

const BAND: Readonly<Record<ProductScore["band"], Tone>> = {
  bad: "danger",
  excellent: "positive",
  good: "positive",
  poor: "accent",
};

/** Its packaging, from our own copy, or an empty tile when it has none. */
const Picture = <Msg>(
  h: Look<Msg>,
  { barcode, imageUrl }: Pick<ProductView, "barcode" | "imageUrl">
) => {
  const { color } = theme(h.reads.app.scheme);
  const square = {
    borderRadius: PICTURE.radius,
    height: PICTURE.size,
    width: PICTURE.size,
  };

  return imageUrl === null
    ? h.view.style({ ...square, backgroundColor: color.surface })
    : Image(h, {
        resizeMode: "contain",
        source: { uri: `${expo.extra.apiUrl}/catalog/image/${barcode}` },
      }).style({ ...square, backgroundColor: "#FFFFFF" });
};

/** A product a search found, as a row of a grouped list. */
export const ProductRow = <Msg>(
  h: Look<Msg>,
  { onOpen, product }: { readonly product: ProductView; readonly onOpen: Msg }
) => {
  const { language, scheme } = h.reads.app;
  const { color, space } = theme(scheme);
  const { barcode, brand, kcalPer100, name, score } = product;
  const kcal = t(language, "logging.products.per100", {
    kcal: formatKcal(kcalPer100, language),
  });

  return Tap(h, { id: `product:${barcode}`, onPress: onOpen })
    .prop(
      "accessibilityLabel",
      t(language, "logging.productVerdict.view", { name })
    )
    .style({
      alignItems: "center",
      flexDirection: "row",
      gap: 12,
      minHeight: 64,
      paddingLeft: space.lg,
      paddingRight: space.md,
      paddingVertical: 10,
    })
    .children(
      Picture(h, product),
      h.view.style({ flex: 1, gap: 1 }).children(
        Text(h, "bodyStrong").prop("numberOfLines", 2).children(name),
        Text(h, "caption", "inkSecondary")
          .prop("numberOfLines", 1)
          .children(brand === null ? kcal : `${brand} · ${kcal}`)
      ),
      score !== null &&
        h.view
          .style({
            alignItems: "center",
            backgroundColor: color[BAND[score.band]],
            borderRadius: 16,
            height: 32,
            justifyContent: "center",
            minWidth: 32,
            paddingHorizontal: 6,
          })
          .children(
            Text(h, "meta")
              .style({ color: "#FFFFFF" })
              .children(String(score.value))
          ),
      Icon({
        color: color.inkTertiary,
        name: "chevron",
        size: 13,
        weight: "bold",
      })
    );
};
