import { beforeEach, describe, expect, it } from 'bun:test';
import type { Meal } from '@gloups/contracts';
import { Array as Arr, DateTime, Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import { CatalogUnavailable, ProductNotFound } from '../domain/errors';
import {
  PRODUCT_VERSION,
  type AdditiveFacts,
  type CachedProduct,
  type CatalogEntry,
  type CatalogProduct,
} from '../domain/product';
import { Catalog } from './catalog';
import { MacroWriter } from './macro-writer';
import { ProductJournal, type LoggedProduct } from './product-journal';
import { ProductSource } from './product-source';
import { Products } from './products';

const product = (name: string, figures: Partial<CatalogProduct> = {}) =>
  ({
    barcode: '1',
    name,
    brand: null,
    kcalPer100: 250,
    proteinPer100: 9,
    carbPer100: 45,
    fatPer100: 3,
    fiberPer100: 4,
    alcoholPer100: 0,
    sugarsPer100: null,
    satFatPer100: null,
    saltPer100: null,
    nutriscoreGrade: 'b',
    nutriscorePoints: null,
    novaGroup: null,
    additives: [],
    organic: false,
    allergens: [],
    ingredients: null,
    categories: ['pains'],
    beverage: false,
    servingG: null,
    packageG: null,
    imageUrl: null,
    ...figures,
  }) as CatalogProduct;

let cached: CachedProduct | undefined;
let fetched: CatalogProduct | null;
let entry: CatalogEntry | undefined;
let macros: { proteinG: number; carbG: number; fatG: number; fiberG: number } | null;
let saved: { product: CatalogProduct; filled: boolean }[];
let sourceCalls: number;
let writerCalls: number;
let logged: LoggedProduct[];
let already: Meal | null;
let entries: CatalogEntry[];
let verdicts: AdditiveFacts[];
let looked: string[][];
let asked: string[][];
/** The calls to the outside catalogue that fail, as in an outage. */
let down: Set<'product' | 'shelf' | 'additives'>;

const memory = Layer.mergeAll(
  Layer.succeed(
    Products,
    Products.of({
      findCached: () => Effect.sync(() => cached),
      save: (one, filled) =>
        Effect.sync(() => {
          saved.push({ product: one, filled });
        }),
      saveMacros: () => Effect.void,
      findEntry: () => Effect.sync(() => entry),
      searchEntries: () => Effect.sync(() => entries),
      knownAdditives: (codes) =>
        Effect.sync(() => {
          looked.push([...codes]);
          return [];
        }),
      saveAdditives: () => Effect.void,
    }),
  ),
  Layer.succeed(
    ProductSource,
    ProductSource.of({
      fetchProduct: () =>
        Effect.suspend(() => {
          sourceCalls += 1;
          return down.has('product') ? Effect.fail(CatalogUnavailable.make()) : Effect.succeed(fetched);
        }),
      fetchAlternatives: () =>
        Effect.suspend(() =>
          down.has('shelf')
            ? Effect.fail(CatalogUnavailable.make())
            : Effect.succeed([{ barcode: '1' }, { barcode: '2' }] as never),
        ),
      fetchAdditives: (codes) =>
        Effect.suspend(() => {
          asked.push(codes);
          if (down.has('additives')) return Effect.fail(CatalogUnavailable.make());
          return Effect.succeed(Arr.filter(verdicts, ({ code }) => codes.includes(code)));
        }),
    }),
  ),
  Layer.succeed(
    MacroWriter,
    MacroWriter.of({
      complete: () =>
        Effect.sync(() => {
          writerCalls += 1;
          return macros;
        }),
    }),
  ),
  Layer.succeed(
    ProductJournal,
    ProductJournal.of({
      alreadyLogged: () => Effect.sync(() => already),
      timeZone: () => Effect.succeed('Europe/Paris'),
      storePackaging: () => Effect.succeed('photo-key'),
      log: (one) =>
        Effect.sync(() => {
          logged.push(one);
          return { id: 'meal-1' } as Meal;
        }),
    }),
  ),
);

const run = <A, E>(use: (catalog: Catalog['Service']) => Effect.Effect<A, E>) =>
  Catalog.use(use).pipe(Effect.provide(Catalog.layer.pipe(Layer.provide(memory))));

const copy = (name: string, age = 0, version = PRODUCT_VERSION): CachedProduct => ({
  product: product(name),
  version,
  fetchedAt: DateTime.nowUnsafe().pipe(DateTime.subtract({ milliseconds: age }), DateTime.toDateUtc),
  macrosFilled: true,
});

beforeEach(() => {
  cached = undefined;
  fetched = null;
  entry = undefined;
  macros = null;
  saved = [];
  sourceCalls = 0;
  writerCalls = 0;
  logged = [];
  already = null;
  entries = [];
  verdicts = [];
  looked = [];
  asked = [];
  down = new Set();
});

describe('Catalog.lookup', () => {
  it('answers from a fresh copy without asking outside', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        cached = copy('Gardé');
        const found = yield* run((catalog) => catalog.lookup('1', 'fr'));

        expect(found.name).toBe('Gardé');
        expect(sourceCalls).toBe(0);
      }),
    ));

  it('fetches again when the copy is stale, and keeps the result', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        cached = copy('Vieux', 40 * 86_400_000);
        fetched = product('Neuf');
        const found = yield* run((catalog) => catalog.lookup('1', 'fr'));

        expect(found.name).toBe('Neuf');
        expect(saved[0]?.product.name).toBe('Neuf');
      }),
    ));

  it('prefers a stale copy to no answer', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        cached = copy('Vieux', 40 * 86_400_000);
        const found = yield* run((catalog) => catalog.lookup('1', 'fr'));

        expect(found.name).toBe('Vieux');
      }),
    ));

  it('falls back on the French export when the source has nothing', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        entry = { barcode: '1', name: 'Export', kcal: 100, organic: false } as CatalogEntry;
        const found = yield* run((catalog) => catalog.lookup('1', 'fr'));

        expect(found.name).toBe('Export');
      }),
    ));

  it('says so when no one knows the product', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const error = yield* run((catalog) => Effect.flip(catalog.lookup('1', 'fr')));

        expect(error).toBeInstanceOf(ProductNotFound);
      }),
    ));

  it('says it could not tell when the source is down and nothing is held', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        down.add('product');
        const error = yield* run((catalog) => Effect.flip(catalog.lookup('1', 'fr')));

        expect(error).toBeInstanceOf(CatalogUnavailable);
      }),
    ));

  it.each([
    ['a stale copy', () => (cached = copy('Vieux', 40 * 86_400_000)), 'Vieux'],
    ['the French export', () => (entry = { barcode: '1', name: 'Export', kcal: 100, organic: false } as CatalogEntry), 'Export'],
  ])('stands in with %s when the source is down', (_, hold, name) =>
    Effect.runPromise(
      Effect.gen(function* () {
        down.add('product');
        hold();
        const found = yield* run((catalog) => catalog.lookup('1', 'fr'));

        expect(found.name).toBe(name);
      }),
    ));

  it('marks additives it could not ask about as unread, not unknown', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        down.add('additives');
        fetched = product('Pain', { additives: ['e471'] });
        const found = yield* run((catalog) => catalog.lookup('1', 'fr'));

        expect(found.additiveFacts).toEqual([{ code: 'e471', name: 'E471', risk: 'unread', adi: null, sourceUrl: null }]);
      }),
    ));

  it('asks the model only for what the label left out, and remembers it filled it', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        fetched = product('Pain', { fiberPer100: 0 });
        macros = { proteinG: 99, carbG: 99, fatG: 99, fiberG: 7 };
        const found = yield* run((catalog) => catalog.lookup('1', 'fr'));

        expect(found).toMatchObject({ proteinPer100: 9, fiberPer100: 7 });
        expect(saved[0]?.filled).toBe(true);
      }),
    ));

  it('asks the model nothing when the label is complete', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        fetched = product('Pain');
        yield* run((catalog) => catalog.lookup('1', 'fr'));

        expect(writerCalls).toBe(0);
        expect(saved[0]?.filled).toBe(false);
      }),
    ));

  it('keeps the product when the model has no answer', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        fetched = product('Pain', { fiberPer100: 0 });
        const found = yield* run((catalog) => catalog.lookup('1', 'fr'));

        expect(found.fiberPer100).toBe(0);
        expect(saved[0]?.filled).toBe(false);
      }),
    ));
});

describe('Catalog.search', () => {
  const row = (barcode: string, name: string, additives: string | null) =>
    ({ barcode, name, kcal: 100, grade: 'b', additives, allergens: null, canonicalId: null }) as CatalogEntry;

  const verdict = (code: string, risk: AdditiveFacts['risk']): AdditiveFacts => ({
    code,
    name: `Nom ${code}`,
    risk,
    adi: null,
    sourceUrl: null,
  });

  it('asks about each additive once for the whole page', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        entries = [row('1', 'Cerise', 'e322,e330'), row('2', 'Fraise', 'e330,e322'), row('3', 'Orange', 'e471')];
        yield* run((catalog) => catalog.search('a', 'fr'));

        expect(looked).toEqual([['e322', 'e330', 'e471']]);
        expect(asked).toEqual([['e322', 'e330', 'e471']]);
      }),
    ));

  it('gives each product its own additives, in the order of its label', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        verdicts = [verdict('e250', 'high'), verdict('e330', 'none')];
        entries = [row('1', 'Cerise', 'e330,e250,e330'), row('2', 'Fraise', 'e250')];
        const [first, second] = yield* run((catalog) => catalog.search('a', 'fr'));

        expect(first === undefined ? undefined : Arr.map(first.additiveFacts, ({ code }) => code)).toEqual([
          'e330',
          'e250',
          'e330',
        ]);
        expect(second?.additiveFacts).toEqual([verdict('e250', 'high')]);
      }),
    ));

  it('keeps an additive nobody could rate, as unknown', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        entries = [row('1', 'Cerise', 'e999')];
        const [found] = yield* run((catalog) => catalog.search('a', 'fr'));

        expect(found?.additiveFacts).toEqual([
          { code: 'e999', name: 'E999', risk: 'unknown', adi: null, sourceUrl: null },
        ]);
      }),
    ));

  it('still answers when the verdicts cannot be had, with the additives unread', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        down.add('additives');
        entries = [row('1', 'Cerise', 'e330')];
        const [found] = yield* run((catalog) => catalog.search('a', 'fr'));

        expect(found === undefined ? undefined : Arr.map(found.additiveFacts, ({ risk }) => risk)).toEqual(['unread']);
      }),
    ));

  it('asks nothing for a page without additives', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        entries = [row('1', 'Cerise', null), row('2', 'Fraise', '')];
        const found = yield* run((catalog) => catalog.search('a', 'fr'));

        expect(Arr.map(found, ({ additiveFacts }) => additiveFacts)).toEqual([[], []]);
        expect(looked).toEqual([]);
      }),
    ));
});

describe('Catalog in English', () => {
  const bilingual = (): CachedProduct => ({ ...copy('Pain complet'), product: product('Pain complet', { nameEn: 'Wholemeal bread' }) });

  it('names a shared product in the language of whoever asks', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        cached = bilingual();

        const english = yield* run((catalog) => catalog.lookup('1', 'en'));
        expect(english.name).toBe('Wholemeal bread');
        const french = yield* run((catalog) => catalog.lookup('1', 'fr'));
        expect(french.name).toBe('Pain complet');
      }),
    ));

  it('sends one name, never the stored pair', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        cached = bilingual();
        const found = yield* run((catalog) => catalog.lookup('1', 'en'));

        expect('nameEn' in found).toBe(false);
      }),
    ));

  it('keeps both names of a fetched product, whoever scanned it', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        fetched = product('Pain complet', { nameEn: 'Wholemeal bread' });
        yield* run((catalog) => catalog.lookup('1', 'en'));

        expect(saved[0]?.product).toMatchObject({ name: 'Pain complet', nameEn: 'Wholemeal bread' });
      }),
    ));

  it('names a product of the French export in French', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        entry = { barcode: '1', name: 'Export', kcal: 100, organic: false } as CatalogEntry;

        const found = yield* run((catalog) => catalog.lookup('1', 'en'));
        expect(found.name).toBe('Export');
      }),
    ));

  it('logs the meal under the English name', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        cached = bilingual();
        const eatenAt = DateTime.nowUnsafe().pipe(DateTime.toDateUtc);
        const input = { userId: UserId.make('user-1'), barcode: '1', grams: 100, eatenAt, language: 'en' as const };
        yield* run((catalog) => catalog.logProduct(input));

        expect(logged[0]?.meal.title).toBe('Wholemeal bread');
      }),
    ));

  it('sends better products with one name', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        cached = bilingual();
        const better = yield* run((catalog) => catalog.alternatives('1', 'en'));

        expect(Arr.every(better, (one) => !('nameEn' in one))).toBe(true);
      }),
    ));
});

describe('Catalog.alternatives', () => {
  it('leaves the product itself out', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        cached = copy('Pain');
        const better = yield* run((catalog) => catalog.alternatives('1', 'fr'));

        expect(Arr.map(better, ({ barcode }) => barcode)).toEqual(['2']);
      }),
    ));

  it('has nothing to offer, rather than failing, when the shelves do not answer', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        cached = copy('Pain');
        down.add('shelf');

        const better = yield* run((catalog) => catalog.alternatives('1', 'fr'));
        expect(better).toEqual([]);
      }),
    ));

  it('has nothing to offer a product without a grade', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        cached = { ...copy('Pain'), product: product('Pain', { nutriscoreGrade: null }) };

        const better = yield* run((catalog) => catalog.alternatives('1', 'fr'));
        expect(better).toEqual([]);
      }),
    ));
});

describe('Catalog.logProduct', () => {
  const input = {
    userId: UserId.make('user-1'),
    barcode: '1',
    grams: 200,
    eatenAt: DateTime.nowUnsafe().pipe(DateTime.toDateUtc),
    requestId: 'request-1',
    language: 'fr' as const,
  };

  it('logs the weighed product with its packaging', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        cached = copy('Pain');
        yield* run((catalog) => catalog.logProduct(input));

        expect(logged[0]?.meal.totalKcal).toBe(500);
        expect(logged[0]?.photoKey).toBe('photo-key');
      }),
    ));

  it('keeps nothing and says it could not tell when the source is down', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        down.add('product');
        const error = yield* run((catalog) => Effect.flip(catalog.logProduct(input)));

        expect(error).toBeInstanceOf(CatalogUnavailable);
        expect(logged).toHaveLength(0);
      }),
    ));

  it('answers the same meal for a request already logged', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        already = { id: 'meal-0' } as Meal;
        const { meal } = yield* run((catalog) => catalog.logProduct(input));

        expect(meal.id).toBe('meal-0');
        expect(logged).toHaveLength(0);
      }),
    ));
});

