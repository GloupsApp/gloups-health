import { GloupsUI } from "@gloups/client/GloupsUI";
import { Language } from "@gloups/domain/rules/language";
import { isValidBarcode, ProductView } from "@gloups/domain/rules/product";
import * as Effect from "effect/Effect";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as Query from "effect/ui/Query";

import { OfflineCatalogue } from "../services/OfflineCatalogue.ts";

/** Nobody knows this barcode. */
const ProductUnknown = Schema.TaggedStruct("ProductUnknown", {});
/** Nobody answered, so nobody can say whether it exists. */
const ProductAway = Schema.TaggedStruct("ProductAway", {});

/**
 * The product behind a barcode. The catalogue on the phone answers first: in an
 * aisle the network is the slow part, when it is there at all.
 */
export class ReadProduct extends Query.Service<ReadProduct>()(
  "catalogue/ReadProduct",
  {
    args: { barcode: Schema.String, language: Language },
    success: ProductView,
    error: Schema.Union([ProductUnknown, ProductAway]),
    staleTime: 0,
  }
) {
  static readonly layer = this.toLayer(
    Effect.map(OfflineCatalogue, (offline) =>
      Effect.fnUntraced(function* ({ barcode, language }) {
        const local = yield* offline.lookup(barcode);

        if (local !== null) {
          return local;
        }

        // The server would refuse it as a mistake of ours.
        if (!isValidBarcode(barcode)) {
          return yield* Effect.fail(ProductUnknown.make({}));
        }

        return yield* GloupsUI.FindProduct.get({
          input: { barcode, language },
        }).pipe(
          Effect.mapError((failure) =>
            Predicate.isTagged(failure, "Rejected") &&
            Predicate.isTagged(failure.rejection, "ProductNotFound")
              ? ProductUnknown.make({})
              : ProductAway.make({})
          )
        );
      })
    )
  );
}
