import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';

import { Catalogue, CatalogueUnavailable } from '../Catalogue.external.ts';
import { Language } from '../rules/language.ts';
import { BetterProduct, named } from '../rules/product.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { Barcode } from './Barcode.ts';
import { ProductNotFound } from './ProductNotFound.rejection.ts';
import { productFinder } from './products.ts';

/** A better product, under its name in the language of whoever asks. */
export const Alternative = Schema.Struct(Struct.omit(BetterProduct.fields, ['nameEn']));
export type Alternative = typeof Alternative.Type;

/**
 * Better-rated products off the same shelf, asked for on their own: a product
 * is useful without them, and they cost another question to the source.
 */
export class ProductAlternatives extends Domain.Query(
  'ProductAlternatives',
  {
    input: { barcode: Barcode, language: Language },
    success: Schema.Array(Alternative),
    middleware: [Session, Throttle],
    rejects: [ProductNotFound, CatalogueUnavailable],
  },
  { description: 'Food products like this one with a better Nutri-Score.' },
) {}

export const ProductAlternativesLive = ProductAlternatives.toLayer(
  Effect.gen(function* () {
    const catalogue = yield* Catalogue;
    const find = yield* productFinder;
    return Effect.fnUntraced(function* ({ barcode, language }) {
      const { categories, nutriscoreGrade: grade } = yield* find(barcode);
      if (categories.length === 0 || grade === null) return [];

      // They are extra: a shelf that does not answer is no failure.
      const better = yield* catalogue
        .alternatives({ categories, grade })
        .pipe(Effect.catchTag('CatalogueUnavailable', () => Effect.succeed([])));
      return Arr.map(
        Arr.filter(better, (one) => one.barcode !== barcode),
        (one) => named(one, language),
      );
    });
  }),
);
