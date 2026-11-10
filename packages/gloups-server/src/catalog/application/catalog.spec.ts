import { beforeEach, describe, expect, it } from 'bun:test';
import type { Meal } from '@gloups/contracts';
import { Effect, Layer } from 'effect';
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
          return down.has('product') ? Effect.fail(new CatalogUnavailable()) : Effect.succeed(fetched);
        }),
      fetchAlternatives: () =>
        Effect.suspend(() =>
          down.has('shelf')
            ? Effect.fail(new CatalogUnavailable())
            : Effect.succeed([{ barcode: '1' }, { barcode: '2' }] as never),
        ),
      fetchAdditives: (codes) =>
        Effect.suspend(() => {
          asked.push(codes);
          if (down.has('additives')) return Effect.fail(new CatalogUnavailable());
          return Effect.succeed(verdicts.filter(({ code }) => codes.includes(code)));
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
  Effect.runPromise(
    Effect.service(Catalog).pipe(
      Effect.flatMap(use),
      Effect.provide(Catalog.layer.pipe(Layer.provide(memory))),
    ),
  );

const copy = (name: string, age = 0, version = PRODUCT_VERSION): CachedProduct => ({
  product: product(name),
  version,
  fetchedAt: new Date(Date.now() - age),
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
  it('answers from a fresh copy without asking outside', async () => {
    cached = copy('Gardé');
    const found = await run((catalog) => catalog.lookup('1', 'fr'));

    expect(found.name).toBe('Gardé');
    expect(sourceCalls).toBe(0);
  });

  it('fetches again when the copy is stale, and keeps the result', async () => {
    cached = copy('Vieux', 40 * 86_400_000);
    fetched = product('Neuf');
    const found = await run((catalog) => catalog.lookup('1', 'fr'));

    expect(found.name).toBe('Neuf');
    expect(saved[0]?.product.name).toBe('Neuf');
  });

  it('prefers a stale copy to no answer', async () => {
    cached = copy('Vieux', 40 * 86_400_000);
    const found = await run((catalog) => catalog.lookup('1', 'fr'));

    expect(found.name).toBe('Vieux');
  });

  it('falls back on the French export when the source has nothing', async () => {
    entry = { barcode: '1', name: 'Export', kcal: 100, organic: false } as CatalogEntry;
    const found = await run((catalog) => catalog.lookup('1', 'fr'));

    expect(found.name).toBe('Export');
  });

  it('says so when no one knows the product', async () => {
    const error = await run((catalog) => Effect.flip(catalog.lookup('1', 'fr')));

    expect(error).toBeInstanceOf(ProductNotFound);
  });

  it('says it could not tell when the source is down and nothing is held', async () => {
    down.add('product');
    const error = await run((catalog) => Effect.flip(catalog.lookup('1', 'fr')));

    expect(error).toBeInstanceOf(CatalogUnavailable);
  });

  it.each([
    ['a stale copy', () => (cached = copy('Vieux', 40 * 86_400_000)), 'Vieux'],
    ['the French export', () => (entry = { barcode: '1', name: 'Export', kcal: 100, organic: false } as CatalogEntry), 'Export'],
  ])('stands in with %s when the source is down', async (_, hold, name) => {
    down.add('product');
    hold();
    const found = await run((catalog) => catalog.lookup('1', 'fr'));

    expect(found.name).toBe(name);
  });

  it('marks additives it could not ask about as unread, not unknown', async () => {
    down.add('additives');
    fetched = product('Pain', { additives: ['e471'] });
    const found = await run((catalog) => catalog.lookup('1', 'fr'));

    expect(found.additiveFacts).toEqual([{ code: 'e471', name: 'E471', risk: 'unread', adi: null, sourceUrl: null }]);
  });

  it('asks the model only for what the label left out, and remembers it filled it', async () => {
    fetched = product('Pain', { fiberPer100: 0 });
    macros = { proteinG: 99, carbG: 99, fatG: 99, fiberG: 7 };
    const found = await run((catalog) => catalog.lookup('1', 'fr'));

    expect(found).toMatchObject({ proteinPer100: 9, fiberPer100: 7 });
    expect(saved[0]?.filled).toBe(true);
  });

  it('asks the model nothing when the label is complete', async () => {
    fetched = product('Pain');
    await run((catalog) => catalog.lookup('1', 'fr'));

    expect(writerCalls).toBe(0);
    expect(saved[0]?.filled).toBe(false);
  });

  it('keeps the product when the model has no answer', async () => {
    fetched = product('Pain', { fiberPer100: 0 });
    const found = await run((catalog) => catalog.lookup('1', 'fr'));

    expect(found.fiberPer100).toBe(0);
    expect(saved[0]?.filled).toBe(false);
  });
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

  it('asks about each additive once for the whole page', async () => {
    entries = [row('1', 'Cerise', 'e322,e330'), row('2', 'Fraise', 'e330,e322'), row('3', 'Orange', 'e471')];
    await run((catalog) => catalog.search('a', 'fr'));

    expect(looked).toEqual([['e322', 'e330', 'e471']]);
    expect(asked).toEqual([['e322', 'e330', 'e471']]);
  });

  it('gives each product its own additives, in the order of its label', async () => {
    verdicts = [verdict('e250', 'high'), verdict('e330', 'none')];
    entries = [row('1', 'Cerise', 'e330,e250,e330'), row('2', 'Fraise', 'e250')];
    const [first, second] = await run((catalog) => catalog.search('a', 'fr'));

    expect(first?.additiveFacts.map(({ code }) => code)).toEqual(['e330', 'e250', 'e330']);
    expect(second?.additiveFacts).toEqual([verdict('e250', 'high')]);
  });

  it('keeps an additive nobody could rate, as unknown', async () => {
    entries = [row('1', 'Cerise', 'e999')];
    const [found] = await run((catalog) => catalog.search('a', 'fr'));

    expect(found?.additiveFacts).toEqual([
      { code: 'e999', name: 'E999', risk: 'unknown', adi: null, sourceUrl: null },
    ]);
  });

  it('still answers when the verdicts cannot be had, with the additives unread', async () => {
    down.add('additives');
    entries = [row('1', 'Cerise', 'e330')];
    const [found] = await run((catalog) => catalog.search('a', 'fr'));

    expect(found?.additiveFacts.map(({ risk }) => risk)).toEqual(['unread']);
  });

  it('asks nothing for a page without additives', async () => {
    entries = [row('1', 'Cerise', null), row('2', 'Fraise', '')];
    const found = await run((catalog) => catalog.search('a', 'fr'));

    expect(found.map(({ additiveFacts }) => additiveFacts)).toEqual([[], []]);
    expect(looked).toEqual([]);
  });
});

describe('Catalog in English', () => {
  const bilingual = (): CachedProduct => ({ ...copy('Pain complet'), product: product('Pain complet', { nameEn: 'Wholemeal bread' }) });

  it('names a shared product in the language of whoever asks', async () => {
    cached = bilingual();

    expect((await run((catalog) => catalog.lookup('1', 'en'))).name).toBe('Wholemeal bread');
    expect((await run((catalog) => catalog.lookup('1', 'fr'))).name).toBe('Pain complet');
  });

  it('sends one name, never the stored pair', async () => {
    cached = bilingual();
    const found = await run((catalog) => catalog.lookup('1', 'en'));

    expect('nameEn' in found).toBe(false);
  });

  it('keeps both names of a fetched product, whoever scanned it', async () => {
    fetched = product('Pain complet', { nameEn: 'Wholemeal bread' });
    await run((catalog) => catalog.lookup('1', 'en'));

    expect(saved[0]?.product).toMatchObject({ name: 'Pain complet', nameEn: 'Wholemeal bread' });
  });

  it('names a product of the French export in French', async () => {
    entry = { barcode: '1', name: 'Export', kcal: 100, organic: false } as CatalogEntry;

    expect((await run((catalog) => catalog.lookup('1', 'en'))).name).toBe('Export');
  });

  it('logs the meal under the English name', async () => {
    cached = bilingual();
    const input = { userId: UserId.make('user-1'), barcode: '1', grams: 100, eatenAt: new Date(), language: 'en' as const };
    await run((catalog) => catalog.logProduct(input));

    expect(logged[0]?.meal.title).toBe('Wholemeal bread');
  });

  it('sends better products with one name', async () => {
    cached = bilingual();
    const better = await run((catalog) => catalog.alternatives('1', 'en'));

    expect(better.every((one) => !('nameEn' in one))).toBe(true);
  });
});

describe('Catalog.alternatives', () => {
  it('leaves the product itself out', async () => {
    cached = copy('Pain');
    const better = await run((catalog) => catalog.alternatives('1', 'fr'));

    expect(better.map(({ barcode }) => barcode)).toEqual(['2']);
  });

  it('has nothing to offer, rather than failing, when the shelves do not answer', async () => {
    cached = copy('Pain');
    down.add('shelf');

    expect(await run((catalog) => catalog.alternatives('1', 'fr'))).toEqual([]);
  });

  it('has nothing to offer a product without a grade', async () => {
    cached = { ...copy('Pain'), product: product('Pain', { nutriscoreGrade: null }) };

    expect(await run((catalog) => catalog.alternatives('1', 'fr'))).toEqual([]);
  });
});

describe('Catalog.logProduct', () => {
  const input = { userId: UserId.make('user-1'), barcode: '1', grams: 200, eatenAt: new Date(), requestId: 'request-1', language: 'fr' as const };

  it('logs the weighed product with its packaging', async () => {
    cached = copy('Pain');
    await run((catalog) => catalog.logProduct(input));

    expect(logged[0]?.meal.totalKcal).toBe(500);
    expect(logged[0]?.photoKey).toBe('photo-key');
  });

  it('keeps nothing and says it could not tell when the source is down', async () => {
    down.add('product');
    const error = await run((catalog) => Effect.flip(catalog.logProduct(input)));

    expect(error).toBeInstanceOf(CatalogUnavailable);
    expect(logged).toHaveLength(0);
  });

  it('answers the same meal for a request already logged', async () => {
    already = { id: 'meal-0' } as Meal;
    const { meal } = await run((catalog) => catalog.logProduct(input));

    expect(meal.id).toBe('meal-0');
    expect(logged).toHaveLength(0);
  });
});
