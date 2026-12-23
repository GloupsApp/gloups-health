import * as Arr from 'effect/Array';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';
import * as Result from 'effect/Result';

import { MacroWriter } from '../Ai/MacroWriter.ts';
import { Catalogue } from '../Catalogue.external.ts';
import { missingMacros, withMacros } from '../rules/macros.ts';
import type { Language } from '../rules/language.ts';
import {
  type AdditiveFacts,
  fromEntry,
  isFresh,
  named,
  orderFacts,
  type Product,
  PRODUCT_VERSION,
  type ProductView,
  rateProduct,
} from '../rules/product.ts';
import { ProductNotFound } from './ProductNotFound.rejection.ts';

/** Finds a product, named in both languages, as it is kept for everyone. */
export const productFinder = Effect.gen(function* () {
  const catalogue = yield* Catalogue;
  const writer = yield* MacroWriter;

  /** The product with what its label left out, or none when there is nothing to add. */
  const completed = Effect.fnUntraced(function* (product: Product) {
    const missing = missingMacros(product);
    if (missing.length === 0) return Option.none<Product>();
    const macros = yield* writer.complete(product, missing);
    return Option.map(macros, (figures) => withMacros(product, missing, figures));
  });

  return Effect.fn('Library.find')(function* (barcode: string) {
    const now = yield* Clock.currentTimeMillis;
    const kept = yield* catalogue.product({ barcode });
    if (kept !== null && isFresh(kept, now)) {
      const filled = kept.macrosFilled ? Option.none<Product>() : yield* completed(kept.product);
      if (Option.isNone(filled)) return kept.product;
      yield* catalogue.saveProduct({ ...kept, product: filled.value, macrosFilled: true });
      return filled.value;
    }

    const answer = yield* Effect.result(catalogue.fetchProduct({ barcode }));
    const fetched = Result.getOrNull(answer);
    if (fetched !== null) {
      const filled = yield* completed(fetched);
      const product = Option.getOrElse(filled, () => fetched);
      yield* catalogue.saveProduct({
        product,
        version: PRODUCT_VERSION,
        fetchedAt: now,
        macrosFilled: Option.isSome(filled),
      });
      return product;
    }

    // Better a copy missing the newer fields than no product at all.
    if (kept !== null) return kept.product;
    // The source limits its callers hard. The national catalogue is held here,
    // and has the name, the calories and the macros.
    const entry = yield* catalogue.entry({ barcode });
    if (entry !== null) return fromEntry(entry);
    // Only a source that answered can say that a product does not exist.
    if (Result.isFailure(answer)) return yield* answer.failure;
    return yield* ProductNotFound.make();
  });
});

/** What is known of the additives of some products, and the codes nobody could be asked about. */
interface Additives {
  readonly known: readonly AdditiveFacts[];
  readonly unread: readonly string[];
}

/**
 * Asks about the additives of some products. The source limits its callers, so
 * a whole page asks once for each, and products without any ask nothing.
 */
export const additiveReader = Effect.gen(function* () {
  const catalogue = yield* Catalogue;
  return Effect.fn('Library.additives')(function* (products: readonly Product[]) {
    const codes = Arr.dedupe(Arr.flatMap(products, (product) => product.additives));
    const none: Additives = { known: [], unread: [] };
    return codes.length === 0 ? none : yield* catalogue.additives({ codes });
  });
});

/** The product as one person reads it. */
export function shownProduct(input: {
  readonly product: Product;
  readonly additives: Additives;
  readonly language: Language;
}): ProductView {
  const { additives, language, product } = input;
  const facts = orderFacts(product.additives, additives.known, new Set(additives.unread));
  return named(rateProduct(product, facts), language);
}
