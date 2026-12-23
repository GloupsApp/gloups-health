// What the tab bar carries: the way to add a meal, or the pile being scanned.
import type { ProductScore } from "@gloups/domain/rules/product-score";
import * as Arr from "effect/Array";

import type { ScannedProduct } from "#ambient/components/ScanSession";
import { t } from "#i18n/index";
import { Glass } from "#kit/Glass";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme, type Tone } from "#kit/theme";
import type { Placement } from "#native/Screens";

interface AccessoryOptions<Msg> {
  /** `inline` is the short form, beside the tabs once the bar has shrunk. */
  readonly placement: Placement;
  readonly products: readonly ScannedProduct[];
  readonly onAdd: Msg;
  readonly onCompare: Msg;
  readonly onEnd: Msg;
}

/** The one control the app exists for: tinted glass, solid where there is none. */
const AddMeal = <Msg>(
  h: Look<Msg>,
  { onAdd, placement }: AccessoryOptions<Msg>
) => {
  const { language, scheme } = h.reads.app;
  const { color, radius } = theme(scheme);

  return Tap(h, { haptic: true, id: `add:${placement}`, onPress: onAdd })
    .prop("accessibilityLabel", t(language, "home.tabs.addMeal"))
    .style({ flex: 1 })
    .children(
      Glass(h, { interactive: true, tint: color.primaryFill })
        .style({
          alignItems: "center",
          borderRadius: radius.pill,
          flex: 1,
          flexDirection: "row",
          gap: 8,
          justifyContent: "center",
          minHeight: 48,
          paddingHorizontal: 16,
        })
        .children(
          Icon({
            color: color.onPrimary,
            name: "plus",
            size: 17,
            weight: "bold",
          }),
          Text(h, "button", "onPrimary")
            .props({ maxFontSizeMultiplier: 1.3, numberOfLines: 1 })
            .children(
              t(
                language,
                placement === "inline" ? "home.tabs.add" : "home.tabs.addMeal"
              )
            )
        )
    );
};

const BAND: Readonly<Record<ProductScore["band"], Tone>> = {
  bad: "danger",
  excellent: "positive",
  good: "positive",
  poor: "accent",
};

/** The pile, as a music app keeps its player: it follows the person around. */
const ScanBar = <Msg>(
  h: Look<Msg>,
  { onCompare, onEnd, placement, products }: AccessoryOptions<Msg>
) => {
  const { language, scheme } = h.reads.app;
  const { color } = theme(scheme);
  const count = { count: products.length };

  return h.view
    .style({ flex: 1, flexDirection: "row", minHeight: 48 })
    .children(
      Tap(h, { id: `compare:${placement}`, onPress: onCompare })
        .prop(
          "accessibilityLabel",
          t(language, "logging.scanSessionBar.compareLabel", count)
        )
        .style({
          alignItems: "center",
          flex: 1,
          flexDirection: "row",
          gap: 10,
          paddingLeft: 14,
        })
        .children(
          h.view.style({ flexDirection: "row" }).children(
            Arr.map(Arr.take(products, 3), ({ barcode, score }, index) =>
              h.view.key(barcode).style({
                backgroundColor:
                  color[score === null ? "inkTertiary" : BAND[score.band]],
                borderColor: color.card,
                borderRadius: 7,
                borderWidth: 2,
                height: 24,
                marginLeft: index === 0 ? 0 : -8,
                width: 24,
              })
            )
          ),
          h.view.style({ flex: 1 }).children(
            Text(h, "label")
              .props({ maxFontSizeMultiplier: 1.3, numberOfLines: 1 })
              .children(t(language, "logging.scanSessionBar.count", count)),
            placement === "regular" &&
              Text(h, "caption", "inkSecondary")
                .props({ maxFontSizeMultiplier: 1.3, numberOfLines: 1 })
                .children(t(language, "logging.scanSessionBar.hint"))
          )
        ),
      // Beside the first one and not in it, where a screen reader cannot go.
      Tap(h, { id: `end:${placement}`, onPress: onEnd })
        .prop("accessibilityLabel", t(language, "logging.scanSessionBar.end"))
        .style({
          alignItems: "center",
          alignSelf: "center",
          height: 44,
          justifyContent: "center",
          marginRight: 2,
          width: 44,
        })
        .children(
          Icon({
            color: color.inkSecondary,
            name: "close",
            size: 15,
            weight: "bold",
          })
        )
    );
};

/** What goes in the tab bar's own accessory, which draws the glass itself. */
export const Accessory = <Msg>(h: Look<Msg>, options: AccessoryOptions<Msg>) =>
  Arr.isReadonlyArrayNonEmpty(options.products)
    ? ScanBar(h, options)
    : AddMeal(h, options);

/** The height of a tab bar with no accessory, above the home indicator. */
const TAB_BAR = { android: 80, ios: 49 } as const;

/** The same, over a tab bar that cannot carry it: before iOS 26, and Android. */
export const FloatingAccessory = <Msg>(
  h: Look<Msg>,
  options: Omit<AccessoryOptions<Msg>, "placement">
) => {
  const { insets, os, scheme } = h.reads.app;
  const { radius, space } = theme(scheme);
  const drawn = Accessory(h, { ...options, placement: "regular" });
  const bar = TAB_BAR[os === "android" ? "android" : "ios"];

  return h.view
    .style({
      borderRadius: radius.pill,
      bottom: insets.bottom + bar + 10,
      flexDirection: "row",
      height: 52,
      left: space.lg,
      pointerEvents: "box-none",
      position: "absolute",
      right: space.lg,
      shadowColor: "#000000",
      shadowOffset: { height: 6, width: 0 },
      shadowOpacity: 0.18,
      shadowRadius: 14,
    })
    .children(
      Arr.isReadonlyArrayNonEmpty(options.products)
        ? Glass(h)
            .style({ borderRadius: radius.pill, flex: 1, flexDirection: "row" })
            .children(drawn)
        : drawn
    );
};
