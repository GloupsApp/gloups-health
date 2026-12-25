import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import { Catalogue } from '../Catalogue.external.ts';
import { Language } from '../rules/language.ts';
import { fromEntry, ProductView, rankEntries } from '../rules/product.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { additiveReader, shownProduct } from './products.ts';

const SHOWN = 20;

/** What is typed in the search field. One letter names too much. */
const SearchText = Schema.String.check(
  Schema.makeFilter((text) => Str.trim(text).length >= 2, { expected: 'two characters or more' }),
  Schema.isMaxLength(200),
);

/** Products of the national catalogue by name, the best known first. */
export class SearchProducts extends Domain.Query(
  'SearchProducts',
  {
    input: { text: SearchText, language: Language },
    success: Schema.Array(ProductView),
    middleware: [Session, Throttle],
  },
  { description: 'Food products whose name holds some words, at most twenty.' },
) {}

export const SearchProductsLive = SearchProducts.toLayer(
  Effect.gen(function* () {
    const catalogue = yield* Catalogue;
    const read = yield* additiveReader;
    return Effect.fnUntraced(function* ({ language, text }) {
      const entries = yield* catalogue.search({ text: Str.trim(text) });
      const products = Arr.map(rankEntries(entries, SHOWN), fromEntry);
      const additives = yield* read(products);
      return Arr.map(products, (product) => shownProduct({ product, additives, language }));
    });
  }),
);
