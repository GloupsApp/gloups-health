import { ProductView } from "@gloups/domain/rules/product";
import * as Arr from "effect/Array";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";
import * as Component from "effect/ui/Component";
import * as UiSchema from "effect/ui/UiSchema";

/** What the pile keeps of a product. */
export const ScannedProduct = Schema.Struct(
  Struct.pick(ProductView.fields, [
    "barcode",
    "brand",
    "imageUrl",
    "kcalPer100",
    "name",
    "nutriscoreGrade",
    "score",
  ])
);
export type ScannedProduct = typeof ScannedProduct.Type;

export const ScanSessionMessage = UiSchema.TaggedEnum({
  Added: { product: ScannedProduct },
  Cleared: {},
  Removed: { barcode: Schema.String },
});

/**
 * The products scanned one after the other to be compared, the last one first.
 * The pile follows the person through the app, over the tab bar, until they
 * end it. The app hosts it.
 */
export const ScanSession = Component.define({
  name: "ScanSession",
  model: Schema.Struct({ products: Schema.Array(ScannedProduct) }),
  message: ScanSessionMessage,
  shares: {
    value: ({ model }) => model.products,
    receives: ["Added", "Cleared", "Removed"],
  },
}).make({
  init: () => ({ products: [] }),
  update: {
    // The same jar, still in front of the camera, is in the pile already.
    Added: ($, { product }) =>
      Arr.some($.model.products, ({ barcode }) => barcode === product.barcode)
        ? $.model
        : $.evolve({ products: (pile) => Arr.prepend(pile, product) }),
    Cleared: ($) => $.evolve({ products: () => [] }),
    Removed: ($, { barcode }) =>
      $.evolve({
        products: (pile) =>
          Arr.filter(pile, (product) => product.barcode !== barcode),
      }),
  },
});
