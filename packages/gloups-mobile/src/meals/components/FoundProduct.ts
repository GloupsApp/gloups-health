import { Image } from "@effect/ui-native/kit/Image";
import type { ProductView } from "@gloups/domain/rules/product";
import * as Predicate from "effect/Predicate";

import { formatCalories } from "#format/format";
import { t } from "#i18n/index";
import { Glass } from "#kit/Glass";
import { Icon } from "#kit/Icon";
import { Tap } from "#kit/Tap";
import { Text } from "#kit/Text";
import { type Look, theme } from "#kit/theme";

import { productPicture } from "../product-picture.ts";

/**
 * What became of a barcode: its product, or why there is none to show.
 * `unknown` is one no base has, `unread` one whose page could not be read.
 */
export type Found = ProductView | "looking" | "unknown" | "unread";

const INSTEAD = {
  looking: ["logging.camera.found.detected", "logging.camera.found.looking"],
  unknown: ["logging.scanner.unknown", "logging.camera.found.photoOrDescribe"],
  unread: [
    "logging.camera.found.unavailable",
    "logging.camera.found.retryLater",
  ],
} as const;

/** The name, and the line under it: what it is, or what can be done instead. */
const wordsOf = <Msg>(h: Look<Msg>, found: Found) => {
  const { language } = h.reads.app;

  if (Predicate.isString(found)) {
    const [name, detail] = INSTEAD[found];

    return { detail: t(language, detail), name: t(language, name) };
  }

  const energy = `${formatCalories(found.kcalPer100, language)} / 100\u00A0g`;

  return {
    detail: found.brand === null ? energy : `${found.brand} · ${energy}`,
    name: found.name,
  };
};

/**
 * What the camera just read, named where it was read. The card opens the
 * product's page and not a meal: a packet says nothing about how much of it is
 * on the plate.
 */
export const FoundProduct = <Msg>(
  h: Look<Msg>,
  {
    found,
    onDismiss,
    onOpen,
  }: { readonly found: Found; readonly onDismiss: Msg; readonly onOpen: Msg }
) => {
  const { language, scheme } = h.reads.app;
  const { color, overlay, radius } = theme(scheme);
  const { detail, name } = wordsOf(h, found);
  const product = Predicate.isString(found) ? null : found;
  const opens = product !== null || found === "looking";
  const onGlass = { color: overlay.onGlass };

  const picture = h.view
    .style({
      alignItems: "center",
      backgroundColor: "#FFFFFF",
      borderRadius: radius.tile,
      height: 44,
      justifyContent: "center",
      overflow: "hidden",
      width: 44,
    })
    .children(
      product === null || product.imageUrl === null
        ? Icon({ color: overlay.ink, name: "barcode", size: 20 })
        : Image(h, {
            resizeMode: "contain",
            source: { uri: productPicture(product) },
          }).style({ height: 44, width: 44 })
    );

  const button = (id: "dismiss" | "open", label: string) =>
    Tap(h, { id, onPress: id === "open" ? onOpen : onDismiss })
      .prop("accessibilityLabel", label)
      .style({
        alignItems: "center",
        borderRadius: radius.pill,
        justifyContent: "center",
        minHeight: 44,
      });

  return Glass(h, { dark: true })
    .style({
      borderRadius: radius.card,
      gap: 10,
      padding: 10,
      width: "100%",
    })
    .children(
      Tap(h, { dim: false, disabled: !opens, id: "found", onPress: onOpen })
        // The same press as its button below, so a screen reader reads the row
        // as text and keeps one button.
        .props({ accessible: false, role: undefined })
        .style({ alignItems: "center", flexDirection: "row", gap: 10 })
        .children(
          picture,
          h.view
            .style({ flex: 1, minWidth: 0 })
            .children(
              product !== null &&
                Text(h, "caption")
                  .style({ color: overlay.onGlassDim, fontSize: 12 })
                  .children(t(language, "logging.camera.found.detected")),
              Text(h, "label")
                .prop("numberOfLines", 1)
                .style(onGlass)
                .children(name),
              Text(h, "caption")
                .prop("numberOfLines", 1)
                .style({ color: overlay.onGlassDim })
                .children(detail)
            )
        ),
      h.view.style({ flexDirection: "row", gap: 6 }).children(
        button("dismiss", t(language, "logging.camera.found.ignoreLabel"))
          .style({ backgroundColor: "rgba(255, 255, 255, 0.16)", flex: 1 })
          .children(
            Text(h, "meta")
              .style(onGlass)
              .children(t(language, "logging.camera.found.ignore"))
          ),
        opens &&
          button(
            "open",
            product === null
              ? t(language, "logging.camera.found.openLabel")
              : t(language, "logging.camera.found.openNamed", { name })
          )
            .style({ backgroundColor: color.primaryFill, flex: 2 })
            .children(
              Text(h, "meta", "onPrimary").children(
                t(language, "logging.scanner.pageLabel")
              )
            )
      )
    );
};
