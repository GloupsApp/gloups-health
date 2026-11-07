import type { Meal, MealType } from '@gloups/contracts';
import { Clock, Context, Effect, Layer } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import { ProductNotFound } from '../domain/errors';
import { missingMacros, withMacros } from '../domain/macros';
import {
  fromEntry,
  isFresh,
  orderFacts,
  productMeal,
  rankEntries,
  rateProduct,
  type Alternative,
  type CatalogProduct,
  type ProductView,
} from '../domain/product';
import { MacroWriter } from './macro-writer';
import { ProductJournal } from './product-journal';
import { ProductSource } from './product-source';
import { Products } from './products';

export interface ProductLog {
  readonly userId: UserId;
  readonly barcode: string;
  readonly grams: number;
  readonly eatenAt: Date;
  readonly mealType?: MealType;
  readonly requestId?: string;
}

export class Catalog extends Context.Service<
  Catalog,
  {
    lookup(barcode: string): Effect.Effect<ProductView, ProductNotFound>;
    /**
     * Products whose name contains what was typed, the shortest first: a search
     * for "nutella" wants the jar, not "Nutella biscuits sachet de 10".
     */
    search(query: string): Effect.Effect<ProductView[]>;
    /**
     * Better-rated products off the same shelf, fetched on demand: a fiche is
     * useful without them, and the search costs a second round trip.
     */
    alternatives(barcode: string): Effect.Effect<Alternative[], ProductNotFound>;
    logProduct(input: ProductLog): Effect.Effect<{ meal: Meal }, ProductNotFound>;
  }
>()('gloups/catalog/Catalog') {
  static readonly layer = Layer.effect(
    Catalog,
    Effect.gen(function* () {
      const products = yield* Products;
      const source = yield* ProductSource;
      const writer = yield* MacroWriter;
      const journal = yield* ProductJournal;

      /**
       * The additive verdicts come from the EFSA through the Open Food Facts
       * taxonomy, cached here: they change when a re-evaluation is published,
       * not when a product is scanned.
       */
      const additiveFacts = Effect.fnUntraced(function* (codes: string[]) {
        if (codes.length === 0) return [];

        const known = yield* products.knownAdditives(codes);
        const missing = codes.filter((code) => !known.some((row) => row.code === code));
        if (missing.length === 0) return orderFacts(codes, known);

        const fetched = yield* source.fetchAdditives(missing);
        if (fetched.length > 0) yield* products.saveAdditives(fetched);
        return orderFacts(codes, [...known, ...fetched]);
      });

      const rate = Effect.fnUntraced(function* (product: CatalogProduct) {
        return rateProduct(product, yield* additiveFacts(product.additives));
      });

      /**
       * What the label left out, read from the product itself and kept, so the
       * next person to scan it finds the line already there.
       */
      const fill = Effect.fnUntraced(function* (product: CatalogProduct, already: boolean) {
        if (already) return product;
        const missing = missingMacros(product);
        if (missing.length === 0) return product;

        const macros = yield* writer.complete(product, missing);
        if (macros === null) return product;

        const completed = withMacros(product, missing, macros);
        yield* products.saveMacros(product.barcode, {
          proteinG: completed.proteinPer100,
          carbG: completed.carbPer100,
          fatG: completed.fatPer100,
          fiberG: completed.fiberPer100,
        });
        return completed;
      });

      const lookup = Effect.fn('Catalog.lookup')(function* (barcode: string) {
        const now = yield* Clock.currentTimeMillis;
        const cached = yield* products.findCached(barcode);
        if (cached !== undefined && isFresh(cached, now)) {
          return yield* rate(yield* fill(cached.product, cached.macrosFilled));
        }

        const fresh = yield* source.fetchProduct(barcode);
        if (fresh === null) {
          // Better a row missing the newer fields than no product at all.
          if (cached !== undefined) return yield* rate(cached.product);

          // Open Food Facts throttles hard, and a throttled request looks exactly
          // like an unknown barcode. The French export sits in our own database
          // for precisely this: it has the name, the calories and the macros.
          const local = yield* products.findEntry(barcode);
          if (local !== undefined) return yield* rate(fromEntry(local));

          return yield* new ProductNotFound();
        }

        const complete = yield* fill(fresh, false);
        yield* products.save(complete, complete !== fresh, new Date(now));
        return yield* rate(complete);
      });

      const search = Effect.fn('Catalog.search')(function* (query: string) {
        const rows = yield* products.searchEntries(query);
        const found = rankEntries(rows, 20).map(fromEntry);
        // A taxonomy call spends the allowance barcode reads depend on, so the whole
        // page asks about each additive once.
        const facts = yield* additiveFacts([...new Set(found.flatMap((product) => product.additives))]);
        return found.map((product) => rateProduct(product, orderFacts(product.additives, facts)));
      });

      const alternatives = Effect.fn('Catalog.alternatives')(function* (barcode: string) {
        const product = yield* lookup(barcode);
        if (product.categories.length === 0 || product.nutriscoreGrade === null) return [];

        const better = yield* source.fetchAlternatives(product.categories, product.nutriscoreGrade);
        return better.filter((candidate) => candidate.barcode !== barcode);
      });

      const logProduct = Effect.fn('Catalog.logProduct')(function* (input: ProductLog) {
        const already = yield* journal.alreadyLogged(input.userId, input.requestId);
        if (already !== null) return { meal: already };

        const product = yield* lookup(input.barcode);
        const timeZone = yield* journal.timeZone(input.userId);
        const meal = productMeal(product, input.grams, input.eatenAt, input.mealType, timeZone);
        const photoKey = yield* journal.storePackaging(input.userId, input.barcode);
        return {
          meal: yield* journal.log({
            userId: input.userId,
            requestId: input.requestId,
            eatenAt: input.eatenAt,
            meal,
            photoKey,
          }),
        };
      });

      return Catalog.of({ lookup, search, alternatives, logProduct });
    }),
  );
}
