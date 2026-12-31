import * as Domain from '@alchemy.run/domain';
import * as Effect from 'effect/Effect';

import { CatalogueUnavailable } from '../Catalogue.external.ts';
import { Language } from '../rules/language.ts';
import { ProductView } from '../rules/product.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { Barcode } from './Barcode.ts';
import { ProductNotFound } from './ProductNotFound.rejection.ts';
import { additiveReader, productFinder, shownProduct } from './products.ts';

/**
 * The product behind a barcode. An outage is refused as one, never as an
 * unknown product: the phone keeps what it could not look up, and forgets what
 * does not exist.
 */
export class FindProduct extends Domain.Query(
  'FindProduct',
  {
    input: { barcode: Barcode, language: Language },
    success: ProductView,
    middleware: [Session, Throttle],
    rejects: [ProductNotFound, CatalogueUnavailable],
  },
  { description: 'A food product by its barcode: its values per 100 g, its additives and its score.' },
) {}

export const FindProductLive = FindProduct.toLayer(
  Effect.gen(function* () {
    const find = yield* productFinder;
    const read = yield* additiveReader;
    return Effect.fnUntraced(function* ({ barcode, language }) {
      const product = yield* find(barcode);
      return shownProduct({ product, additives: yield* read([product]), language });
    });
  }),
);
