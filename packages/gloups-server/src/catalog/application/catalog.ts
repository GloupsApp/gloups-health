import type { Meal, MealType } from '@gloups/contracts';
import { Array as Arr, Clock, Context, Effect, Layer, Option, Result } from 'effect';
import type { Language } from '../../shared/domain/language';
import type { UserId } from '../../shared/domain/user-id';
import { type CatalogUnavailable, ProductNotFound } from '../domain/errors';
import { missingMacros, withMacros } from '../domain/macros';
import {
  fromEntry,
  isFresh,
  named,
  orderFacts,
  productMeal,
  rankEntries,
  rateProduct,
  type AdditiveFacts,
  type Alternative,
  type CatalogProduct,
  type ProductView,
} from '../domain/product';
import { MacroWriter } from './macro-writer';
import { ProductJournal } from './product-journal';
import { ProductSource } from './product-source';
import { Products } from './products';
import { dateAt } from '../../shared/domain/wall-clock';

export interface ProductLog {
  readonly userId: UserId;
  readonly barcode: string;
  readonly grams: number;
  readonly eatenAt: Date;
  readonly mealType?: MealType;
  readonly requestId?: string;
  /** What the person reads: the meal takes the product's name in it. */
  readonly language: Language;
}

/** A product as one person is shown it, named in their language. */
export type ServedProduct = Omit<ProductView, 'nameEn'>;
export type ServedAlternative = Omit<Alternative, 'nameEn'>;

export class Catalog extends Context.Service<
  Catalog,
  {
    /** Fails as unavailable only when the source did not answer and nothing here stands in. */
    lookup(barcode: string, language: Language): Effect.Effect<ServedProduct, ProductNotFound | CatalogUnavailable>;
    /**
     * Products whose name contains what was typed, the shortest first: a search
     * for "nutella" wants the jar, not "Nutella biscuits sachet de 10".
     */
    search(query: string, language: Language): Effect.Effect<ServedProduct[]>;
    /**
     * Better-rated products off the same shelf, fetched on demand: a fiche is
     * useful without them, and the search costs a second round trip.
     */
    alternatives(
      barcode: string,
      language: Language,
    ): Effect.Effect<ServedAlternative[], ProductNotFound | CatalogUnavailable>;
    logProduct(input: ProductLog): Effect.Effect<{ meal: Meal }, ProductNotFound | CatalogUnavailable>;
  }
>()('@gloups/server/catalog/application/catalog') {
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
        const none = new Set<string>();
        if (codes.length === 0) return { known: [] as AdditiveFacts[], unread: none };

        const known = yield* products.knownAdditives(codes);
        const missing = Arr.filter(codes, (code) => !Arr.some(known, (row) => row.code === code));
        if (missing.length === 0) return { known, unread: none };

        // A fiche without the verdicts is still a fiche, so a failure here only
        // marks those additives unread, and the next lookup asks again.
        const fetched = yield* Effect.option(source.fetchAdditives(missing));
        if (Option.isNone(fetched)) return { known, unread: new Set(missing) };
        if (fetched.value.length > 0) yield* products.saveAdditives(fetched.value);
        return { known: [...known, ...fetched.value], unread: none };
      });

      const rated = (product: CatalogProduct, facts: { known: AdditiveFacts[]; unread: ReadonlySet<string> }) =>
        rateProduct(product, orderFacts(product.additives, facts.known, facts.unread));

      const rate = Effect.fnUntraced(function* (product: CatalogProduct) {
        const facts = yield* additiveFacts(product.additives);
        return rated(product, facts);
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

      /** The product with both its names, as it is kept for everyone. */
      const find = Effect.fn('Catalog.lookup')(function* (barcode: string) {
        const now = yield* Clock.currentTimeMillis;
        const cached = yield* products.findCached(barcode);
        if (cached !== undefined && isFresh(cached, now)) {
          const filled = yield* fill(cached.product, cached.macrosFilled);
          return yield* rate(filled);
        }

        const answer = yield* Effect.result(source.fetchProduct(barcode));
        if (Result.isFailure(answer) || answer.success === null) {
          // Better a row missing the newer fields than no product at all.
          if (cached !== undefined) return yield* rate(cached.product);

          // Open Food Facts throttles hard. The French export sits in our own
          // database for precisely this: it has the name, the calories and the macros.
          const local = yield* products.findEntry(barcode);
          if (local !== undefined) return yield* rate(fromEntry(local));

          // Only a source that answered can say a product does not exist.
          if (Result.isFailure(answer)) return yield* answer.failure;
          return yield* ProductNotFound.make();
        }

        const fresh = answer.success;
        const complete = yield* fill(fresh, false);
        yield* products.save(complete, complete !== fresh, dateAt(now));
        return yield* rate(complete);
      });

      const lookup = (barcode: string, language: Language) =>
        find(barcode).pipe(Effect.map((product) => named(product, language)));

      const search = Effect.fn('Catalog.search')(function* (query: string, language: Language) {
        const rows = yield* products.searchEntries(query);
        const found = Arr.map(rankEntries(rows, 20), (row) => fromEntry(row));
        // A taxonomy call spends the allowance barcode reads depend on, so the whole
        // page asks about each additive once.
        const facts = yield* additiveFacts([...new Set(Arr.flatMap(found, (product) => product.additives))]);
        return Arr.map(found, (product) => named(rated(product, facts), language));
      });

      const alternatives = Effect.fn('Catalog.alternatives')(function* (barcode: string, language: Language) {
        const product = yield* find(barcode);
        if (product.categories.length === 0 || product.nutriscoreGrade === null) return [];

        // Suggestions are extra: a fiche without them is not a failure.
        const better = yield* source
          .fetchAlternatives(product.categories, product.nutriscoreGrade)
          .pipe(Effect.orElseSucceed((): Alternative[] => []));
        return Arr.map(
          Arr.filter(better, (candidate) => candidate.barcode !== barcode),
          (candidate) => named(candidate, language),
        );
      });

      const logProduct = Effect.fn('Catalog.logProduct')(function* (input: ProductLog) {
        const already = yield* journal.alreadyLogged(input.userId, input.requestId);
        if (already !== null) return { meal: already };

        const product = yield* lookup(input.barcode, input.language);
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
