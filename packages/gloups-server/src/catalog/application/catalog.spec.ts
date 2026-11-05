import { beforeEach, describe, expect, it } from 'bun:test';
import type { Meal } from '@gloups/contracts';
import { Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import { ProductNotFound } from '../domain/errors';
import { PRODUCT_VERSION, type CachedProduct, type CatalogEntry, type CatalogProduct } from '../domain/product';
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
      searchEntries: () => Effect.succeed([]),
      knownAdditives: () => Effect.succeed([]),
      saveAdditives: () => Effect.void,
    }),
  ),
  Layer.succeed(
    ProductSource,
    ProductSource.of({
      fetchProduct: () =>
        Effect.sync(() => {
          sourceCalls += 1;
          return fetched;
        }),
      fetchAlternatives: () =>
        Effect.succeed([{ barcode: '1' }, { barcode: '2' }] as never),
      fetchAdditives: () => Effect.succeed([]),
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
});

describe('Catalog.lookup', () => {
  it('answers from a fresh copy without asking outside', async () => {
    cached = copy('Gardé');
    const found = await run((catalog) => catalog.lookup('1'));

    expect(found.name).toBe('Gardé');
    expect(sourceCalls).toBe(0);
  });

  it('fetches again when the copy is stale, and keeps the result', async () => {
    cached = copy('Vieux', 40 * 86_400_000);
    fetched = product('Neuf');
    const found = await run((catalog) => catalog.lookup('1'));

    expect(found.name).toBe('Neuf');
    expect(saved[0]?.product.name).toBe('Neuf');
  });

  it('prefers a stale copy to no answer', async () => {
    cached = copy('Vieux', 40 * 86_400_000);
    const found = await run((catalog) => catalog.lookup('1'));

    expect(found.name).toBe('Vieux');
  });

  it('falls back on the French export when the source has nothing', async () => {
    entry = { barcode: '1', name: 'Export', kcal: 100, organic: false } as CatalogEntry;
    const found = await run((catalog) => catalog.lookup('1'));

    expect(found.name).toBe('Export');
  });

  it('says so when no one knows the product', async () => {
    const error = await run((catalog) => Effect.flip(catalog.lookup('1')));

    expect(error).toBeInstanceOf(ProductNotFound);
  });

  it('asks the model only for what the label left out, and remembers it filled it', async () => {
    fetched = product('Pain', { fiberPer100: 0 });
    macros = { proteinG: 99, carbG: 99, fatG: 99, fiberG: 7 };
    const found = await run((catalog) => catalog.lookup('1'));

    expect(found).toMatchObject({ proteinPer100: 9, fiberPer100: 7 });
    expect(saved[0]?.filled).toBe(true);
  });

  it('asks the model nothing when the label is complete', async () => {
    fetched = product('Pain');
    await run((catalog) => catalog.lookup('1'));

    expect(writerCalls).toBe(0);
    expect(saved[0]?.filled).toBe(false);
  });

  it('keeps the product when the model has no answer', async () => {
    fetched = product('Pain', { fiberPer100: 0 });
    const found = await run((catalog) => catalog.lookup('1'));

    expect(found.fiberPer100).toBe(0);
    expect(saved[0]?.filled).toBe(false);
  });
});

describe('Catalog.alternatives', () => {
  it('leaves the product itself out', async () => {
    cached = copy('Pain');
    const better = await run((catalog) => catalog.alternatives('1'));

    expect(better.map(({ barcode }) => barcode)).toEqual(['2']);
  });

  it('has nothing to offer a product without a grade', async () => {
    cached = { ...copy('Pain'), product: product('Pain', { nutriscoreGrade: null }) };

    expect(await run((catalog) => catalog.alternatives('1'))).toEqual([]);
  });
});

describe('Catalog.logProduct', () => {
  const input = { userId: UserId.make('user-1'), barcode: '1', grams: 200, eatenAt: new Date(), requestId: 'request-1' };

  it('logs the weighed product with its packaging', async () => {
    cached = copy('Pain');
    await run((catalog) => catalog.logProduct(input));

    expect(logged[0]?.meal.totalKcal).toBe(500);
    expect(logged[0]?.photoKey).toBe('photo-key');
  });

  it('answers the same meal for a request already logged', async () => {
    already = { id: 'meal-0' } as Meal;
    const { meal } = await run((catalog) => catalog.logProduct(input));

    expect(meal.id).toBe('meal-0');
    expect(logged).toHaveLength(0);
  });
});
