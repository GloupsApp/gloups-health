// What is drawn over the camera that reads barcodes.
import type { ShoppingItem } from "@gloups/domain/Kitchen/ShoppingItem";
import * as Arr from "effect/Array";
import * as Option from "effect/Option";

import type { ScannedProduct } from "#ambient/components/ScanSession";
import { t } from "#i18n/index";
import { Button } from "#kit/Button";
import { Glass } from "#kit/Glass";
import { Group } from "#kit/Group";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { BAND_FILL, BAND_ON_FILL } from "../product.ts";
import { Packaging } from "./Packaging.ts";
import { ScoreRing } from "./Score.ts";

/** The frame is only paint: the camera reads all it sees. */
export const Reticle = <Msg>(h: Look<Msg>, said: string) => {
  const { overlay, radius, space } = theme(h.reads.app.scheme);

  return h.view
    .style({
      alignItems: "center",
      bottom: 0,
      gap: space.lg,
      justifyContent: "center",
      left: 0,
      pointerEvents: "none",
      position: "absolute",
      right: 0,
      top: 0,
    })
    .children(
      h.view.style({
        borderColor: "#ffffffd9",
        borderCurve: "continuous",
        borderRadius: 22,
        borderWidth: 2,
        height: 150,
        width: 250,
      }),
      Glass(h, { dark: true })
        .style({
          borderRadius: radius.pill,
          paddingHorizontal: 14,
          paddingVertical: 7,
        })
        .children(
          Text(h, "meta")
            .prop("accessibilityLiveRegion", "polite")
            .style({ color: overlay.onGlass })
            .children(said)
        )
    );
};

/** A dark capsule of two lines at the foot of the camera. */
const Pill = <Msg>(
  h: Look<Msg>,
  { caption, title }: { readonly title: string; readonly caption: string }
) => {
  const { overlay } = theme(h.reads.app.scheme);

  return h.view.children(
    Text(h, "label").style({ color: overlay.onGlass }).children(title),
    Text(h, "caption").style({ color: overlay.onGlassDim }).children(caption)
  );
};

/** The list opened this scanner, and is right below it. */
export const ToList = <Msg>(
  h: Look<Msg>,
  {
    items,
    onPress,
  }: { readonly items: readonly ShoppingItem[]; readonly onPress: Msg }
) => {
  const { language, scheme } = h.reads.app;
  const { overlay, radius, space } = theme(scheme);
  const left = Arr.filter(items, ({ checked }) => !checked).length;

  return Tap(h, { id: "list", onPress: () => onPress })
    .prop("accessibilityLabel", t(language, "logging.scanner.listLabel"))
    .style({ flex: 1 })
    .children(
      Glass(h, { dark: true, interactive: true })
        .style({
          alignItems: "center",
          borderRadius: radius.pill,
          flexDirection: "row",
          gap: space.md,
          minHeight: 52,
          paddingHorizontal: 18,
        })
        .children(
          Icon({ color: overlay.onGlass, name: "list", size: 20 }),
          Pill(h, {
            caption: t(language, "logging.scanner.left", {
              left,
              total: items.length,
            }),
            title: t(language, "logging.scanner.list"),
          })
        )
    );
};

/** The pile scanned so far, by the marks on top of it. */
export const Compare = <Msg>(
  h: Look<Msg>,
  {
    onPress,
    products,
  }: { readonly products: readonly ScannedProduct[]; readonly onPress: Msg }
) => {
  const { language, scheme } = h.reads.app;
  const { color, font, overlay, radius } = theme(scheme);

  return Tap(h, { id: "compare", onPress: () => onPress })
    .prop("accessibilityLabel", t(language, "logging.scanner.compareLabel"))
    .children(
      Glass(h, { dark: true, interactive: true })
        .style({
          alignItems: "center",
          borderRadius: radius.pill,
          flexDirection: "row",
          gap: 10,
          minHeight: 52,
          paddingLeft: 14,
          paddingRight: 18,
        })
        .children(
          h.view.style({ flexDirection: "row" }).children(
            Arr.map(Arr.take(products, 3), ({ barcode, score }, at) =>
              h.view
                .key(barcode)
                .style({
                  alignItems: "center",
                  backgroundColor:
                    color[score === null ? "surface" : BAND_FILL[score.band]],
                  borderColor: overlay.onGlass,
                  borderRadius: 14,
                  borderWidth: 2,
                  height: 28,
                  justifyContent: "center",
                  marginLeft: at === 0 ? 0 : -6,
                  minWidth: 28,
                  paddingHorizontal: 4,
                })
                .children(
                  h.text
                    .prop("maxFontSizeMultiplier", 1)
                    .style({
                      ...font.rounded,
                      color:
                        color[
                          score === null
                            ? "inkSecondary"
                            : BAND_ON_FILL[score.band]
                        ],
                      fontSize: 11,
                    })
                    .children(String(score?.value ?? "?"))
                )
            )
          ),
          Pill(h, {
            caption: t(language, "logging.scanner.products", {
              count: products.length,
            }),
            title: t(language, "logging.scanner.compare"),
          })
        )
    );
};

/**
 * What the last product scanned is to the shopping list. Opaque on purpose: a
 * verdict read in an aisle cannot depend on what the camera sees.
 */
export const ShopCard = <Msg>(
  h: Look<Msg>,
  {
    line,
    onOpen,
    onTake,
    product,
  }: {
    readonly product: ScannedProduct;
    /** The line it answers. */
    readonly line: Option.Option<ShoppingItem>;
    readonly onTake: Msg;
    readonly onOpen: Msg;
  }
) => {
  const { language, scheme } = h.reads.app;
  const { space } = theme(scheme);
  const isListed = Option.isSome(line);

  return Group(h)
    .style({ gap: space.md, padding: 14 })
    .children(
      h.view
        .style({ alignItems: "center", flexDirection: "row", gap: space.md })
        .children(
          Packaging(h, { product, radius: 14, size: 50 }),
          h.view.style({ flex: 1, gap: 2 }).children(
            Text(h, "label").prop("numberOfLines", 2).children(product.name),
            Text(
              h,
              "caption",
              isListed ? "positiveText" : "inkSecondary"
            ).children(
              Option.match(line, {
                onNone: () => t(language, "logging.scanner.notOnList"),
                onSome: ({ name }) =>
                  t(language, "logging.scanner.onList", { name }),
              })
            )
          ),
          ScoreRing(h, {
            fontSize: 16,
            score: product.score,
            size: 48,
            stroke: 6,
          })
        ),
      h.view.style({ flexDirection: "row", gap: space.sm }).children(
        Button(h, {
          id: "take",
          label: t(
            language,
            isListed ? "logging.scanner.check" : "logging.scanner.addToList"
          ),
          onPress: onTake,
        })
          .prop(
            "accessibilityLabel",
            t(
              language,
              isListed
                ? "logging.scanner.checkLabel"
                : "logging.scanner.addToList"
            )
          )
          .style({ flex: 1, minHeight: 44 }),
        Button(h, {
          id: "page",
          label: t(language, "logging.scanner.page"),
          onPress: onOpen,
          variant: "secondary",
        })
          .prop("accessibilityLabel", t(language, "logging.scanner.pageLabel"))
          .style({ flex: 1, minHeight: 44 })
      )
    );
};
