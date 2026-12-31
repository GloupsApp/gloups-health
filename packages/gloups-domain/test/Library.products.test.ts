import * as Domain from '@alchemy.run/domain';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Cause from 'effect/Cause';
import * as Effect from 'effect/Effect';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as TestClock from 'effect/testing/TestClock';

import { MacroWriter } from '../src/Ai/MacroWriter.ts';
import { Catalogue, CatalogueUnavailable, type OfflineManifest as Manifest } from '../src/Catalogue.external.ts';
import { CurrentPerson } from '../src/CurrentPerson.context.ts';
import { FindProduct, FindProductLive } from '../src/Library/FindProduct.query.ts';
import { OfflineManifest, OfflineManifestLive } from '../src/Library/OfflineManifest.query.ts';
import { ProductAlternatives, ProductAlternativesLive } from '../src/Library/ProductAlternatives.query.ts';
import { ProductNotFound } from '../src/Library/ProductNotFound.rejection.ts';
import { SearchProducts, SearchProductsLive } from '../src/Library/SearchProducts.query.ts';
import { PersonId } from '../src/Person.id.ts';
import { DAY_MS } from '../src/rules/calendar.ts';
import type { Macro, Macros } from '../src/rules/macros.ts';
import {
  type AdditiveFacts,
  type CatalogueEntry,
  type Product,
  PRODUCT_VERSION,
  type StoredProduct,
} from '../src/rules/product.ts';
import { Session, Unauthorized } from '../src/Session.middleware.ts';
import { Throttle, Throttled } from '../src/Throttle.middleware.ts';

class Library extends Domain.Model('Library', {
  aggregates: [],
  queries: [FindProduct, SearchProducts, ProductAlternatives, OfflineManifest],
}) {}
class LibraryApi extends Domain.Api('LibraryApi', {
  model: Library,
  queries: ['FindProduct', 'SearchProducts', 'ProductAlternatives', 'OfflineManifest'],
}) {}

const now = Date.UTC(2026, 11, 23, 12);
const barcode = '3000000000001';
const other = '3000000000002';
const inFrench = { barcode, language: 'fr' } as const;
const inEnglish = { barcode, language: 'en' } as const;
const away = CatalogueUnavailable.make();

const bread: Product = {
  barcode,
  name: 'Pain complet',
  nameEn: 'Wholemeal bread',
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
  categories: ['breads'],
  beverage: false,
  servingG: null,
  packageG: null,
  imageUrl: null,
};
const noFiber: Product = { ...bread, fiberPer100: 0 };
const fresh: StoredProduct = {
  product: bread,
  version: PRODUCT_VERSION,
  fetchedAt: now - DAY_MS,
  macrosFilled: true,
};
const stale: StoredProduct = {
  ...fresh,
  product: { ...bread, name: 'Ancien', nameEn: null },
  fetchedAt: now - 40 * DAY_MS,
};

const entryOf = (fields: Partial<CatalogueEntry> = {}): CatalogueEntry => ({
  barcode,
  name: 'Export',
  brand: null,
  kcal: 100,
  protein: null,
  carb: null,
  fat: null,
  fiber: null,
  sugars: null,
  satFat: null,
  salt: null,
  grade: 'b',
  nova: null,
  additives: null,
  allergens: null,
  organic: false,
  servingG: null,
  packageG: null,
  imageUrl: null,
  canonicalId: null,
  scans: null,
  ...fields,
});

const factsOf = (code: string, risk: AdditiveFacts['risk']): AdditiveFacts => ({
  code,
  name: `Named ${code}`,
  risk,
  adi: null,
  sourceUrl: null,
});

const better = (code: string) => ({
  barcode: code,
  name: 'Pain de seigle',
  nameEn: 'Rye bread',
  brand: null,
  nutriscoreGrade: 'a',
  novaGroup: 1,
  kcalPer100: 220,
  imageUrl: null,
});

const manifest: Manifest = {
  version: '2026-12-20',
  products: 900_000,
  bytes: 40_000_000,
  country: 'fr',
  delta: null,
};

interface World {
  /** The copy kept from an earlier lookup. What is saved replaces it. */
  readonly kept?: StoredProduct;
  /** What the outside source has. */
  readonly source?: Product;
  readonly entries?: readonly CatalogueEntry[];
  readonly macros?: Macros;
  readonly facts?: readonly AdditiveFacts[];
  /** The calls the source does not answer. */
  readonly down?: readonly ('product' | 'shelf' | 'additives')[];
  readonly session?: Layer.Layer<Session>;
  readonly limit?: Layer.Layer<Throttle>;
}

const signedIn = Layer.succeed(
  Session,
  Effect.provideService(CurrentPerson, { personId: PersonId.make('sam') }),
);

/** The four queries as a client asks them, over products that live in memory. */
const library = Effect.fnUntraced(function* (world: World = {}) {
  yield* TestClock.setTime(now);
  let kept = world.kept ?? null;
  const calls: { readonly op: string; readonly args: unknown }[] = [];
  const isDown = (what: 'product' | 'shelf' | 'additives') => world.down?.includes(what) === true;
  const told = <A>(op: string, args: unknown, answer: () => A) =>
    Effect.sync(() => {
      calls.push({ op, args });
      return answer();
    });
  const entries = world.entries ?? [];

  const outside = Catalogue.toLayer(
    Effect.succeed({
      product: (args) => told('product', args, () => kept),
      fetchProduct: (args) =>
        told('fetchProduct', args, () => world.source ?? null).pipe(
          Effect.filterOrFail(
            () => !isDown('product'),
            () => away,
          ),
        ),
      saveProduct: (args) =>
        told('saveProduct', args, () => {
          kept = args;
        }),
      entry: (args) =>
        told('entry', args, () =>
          Option.getOrNull(Arr.findFirst(entries, (one) => one.barcode === args.barcode)),
        ),
      search: (args) => told('search', args, () => entries),
      alternatives: (args) =>
        told('alternatives', args, () => [better(barcode), better(other)]).pipe(
          Effect.filterOrFail(
            () => !isDown('shelf'),
            () => away,
          ),
        ),
      additives: (args) =>
        told('additives', args, () => ({
          known: Arr.filter(world.facts ?? [], ({ code }) => args.codes.includes(code)),
          unread: isDown('additives') ? args.codes : [],
        })),
      manifest: (args) => told('manifest', args, () => (args.country === 'fr' ? manifest : null)),
    }),
  );
  const writer = Layer.succeed(MacroWriter, {
    complete: (_label, missing: readonly Macro[]) =>
      told('complete', { missing }, () => Option.fromUndefinedOr(world.macros)),
  });
  const queries = Layer.mergeAll(
    FindProductLive,
    SearchProductsLive,
    ProductAlternativesLive,
    OfflineManifestLive,
  );
  const model = Library.layer(queries).pipe(
    Layer.provide(Layer.mergeAll(outside, writer, Domain.InMemory)),
  );
  const guards = Layer.merge(
    world.session ?? signedIn,
    world.limit ?? Layer.succeed(Throttle, (effect) => effect),
  );
  const services = yield* model.pipe(Layer.merge(guards), Layer.build);
  const client = yield* LibraryApi.clientInProcess.pipe(Effect.provide(services));

  return {
    client,
    calls,
    /** What was asked of one operation, in order. */
    sent: (op: string) => Arr.flatMap(calls, (call) => (call.op === op ? [call.args] : [])),
    kept: () => kept,
  };
});

describe('finding a product', () => {
  it.effect('answers from a fresh copy without asking outside', () =>
    Effect.gen(function* () {
      const { calls, client } = yield* library({ kept: fresh, source: { ...bread, name: 'Neuf' } });
      const found = yield* client.FindProduct(inFrench);
      expect(found).toMatchObject({ barcode, name: 'Pain complet' });
      expect(calls).toEqual([{ op: 'product', args: { barcode } }]);
    }),
  );

  it.effect('asks again when the copy is stale, and keeps the answer', () =>
    Effect.gen(function* () {
      const { client, kept } = yield* library({ kept: stale, source: bread });
      const found = yield* client.FindProduct(inFrench);
      expect(found).toMatchObject({ name: 'Pain complet' });
      expect(kept()).toEqual({
        product: bread,
        version: PRODUCT_VERSION,
        fetchedAt: now,
        macrosFilled: false,
      });
    }),
  );

  it.effect('asks again when the copy is from before a field was read', () =>
    Effect.gen(function* () {
      const old = { ...fresh, version: PRODUCT_VERSION - 1 };
      const { client, sent } = yield* library({ kept: old, source: bread });
      yield* client.FindProduct(inFrench);
      expect(sent('fetchProduct')).toEqual([{ barcode }]);
    }),
  );

  it.effect.each([
    { why: 'has no such product', down: [] },
    { why: 'is away', down: ['product'] },
  ] as const)('shows a stale copy, unsaved, when the source $why', ({ down }) =>
    Effect.gen(function* () {
      const { client, kept } = yield* library({ kept: stale, entries: [entryOf()], down });
      const found = yield* client.FindProduct(inFrench);
      expect(found).toMatchObject({ name: 'Ancien' });
      expect(kept()).toEqual(stale);
    }),
  );

  it.effect.each([
    { why: 'has no such product', down: [] },
    { why: 'is away', down: ['product'] },
  ] as const)('falls back on the national catalogue when the source $why', ({ down }) =>
    Effect.gen(function* () {
      const { client, kept } = yield* library({ entries: [entryOf()], down });
      const found = yield* client.FindProduct(inEnglish);
      expect(found).toMatchObject({ name: 'Export', kcalPer100: 100 });
      expect(kept()).toBeNull();
    }),
  );

  it.effect('says so when nobody knows the product', () =>
    Effect.gen(function* () {
      const { client } = yield* library();
      const refused = yield* client.FindProduct(inFrench).pipe(Effect.flip);
      expect(refused).toEqual(ProductNotFound.make());
    }),
  );

  it.effect('never calls a product unknown when the source is away', () =>
    Effect.gen(function* () {
      const { client } = yield* library({ down: ['product'] });
      const refused = yield* client.FindProduct(inFrench).pipe(Effect.flip);
      expect(refused).toEqual(away);
    }),
  );

  it.effect('names a shared product in the language of whoever asks, and sends one name', () =>
    Effect.gen(function* () {
      const { client } = yield* library({ kept: fresh });
      const english = yield* client.FindProduct(inEnglish);
      const french = yield* client.FindProduct(inFrench);
      expect([english.name, french.name]).toEqual(['Wholemeal bread', 'Pain complet']);
      expect(english).not.toHaveProperty('nameEn');
    }),
  );

  it.effect('rates it, and marks the additives nobody could be asked about as unread', () =>
    Effect.gen(function* () {
      const { client } = yield* library({
        source: { ...bread, additives: ['e471', 'e330'] },
        facts: [factsOf('e330', 'none')],
        down: ['additives'],
      });
      const found = yield* client.FindProduct(inFrench);
      expect(found.additiveFacts).toEqual([
        { code: 'e471', name: 'E471', risk: 'unread', adi: null, sourceUrl: null },
        factsOf('e330', 'none'),
      ]);
      expect(found.score).not.toBeNull();
    }),
  );
});

describe('the macros a label left out', () => {
  const macros: Macros = { proteinG: 99, carbG: 99, fatG: 99, fiberG: 7 };

  it.effect('are asked for once, and declared figures stand', () =>
    Effect.gen(function* () {
      const { client, kept, sent } = yield* library({ source: noFiber, macros });
      const found = yield* client.FindProduct(inFrench);
      expect(found).toMatchObject({ proteinPer100: 9, carbPer100: 45, fatPer100: 3, fiberPer100: 7 });
      expect(kept()).toMatchObject({ macrosFilled: true, product: { fiberPer100: 7 } });

      const again = yield* client.FindProduct(inFrench);
      expect(again).toEqual(found);
      expect(sent('complete')).toEqual([{ missing: ['fibres'] }]);
    }),
  );

  it.effect('are filled on a copy kept without them, which stays as old as it was', () =>
    Effect.gen(function* () {
      const kept = { ...fresh, product: noFiber, macrosFilled: false };
      const asked = yield* library({ kept, macros });
      const found = yield* asked.client.FindProduct(inFrench);
      expect(found).toMatchObject({ fiberPer100: 7 });
      expect(asked.kept()).toEqual({ ...kept, product: { ...noFiber, fiberPer100: 7 }, macrosFilled: true });
    }),
  );

  it.effect('are not asked for again when they were filled and one is still zero', () =>
    Effect.gen(function* () {
      const { client, sent } = yield* library({ kept: { ...fresh, product: noFiber }, macros });
      const found = yield* client.FindProduct(inFrench);
      expect(found).toMatchObject({ fiberPer100: 0 });
      expect(sent('complete')).toEqual([]);
    }),
  );

  it.effect('are not asked for when the label is complete', () =>
    Effect.gen(function* () {
      const { client, sent } = yield* library({ source: bread, macros });
      yield* client.FindProduct(inFrench);
      expect(sent('complete')).toEqual([]);
    }),
  );

  it.effect.each([
    { from: 'the source', world: { source: noFiber } },
    { from: 'the copy kept', world: { kept: { ...fresh, product: noFiber, macrosFilled: false } } },
  ])('leave a product of $from standing when nobody can tell them, to be asked again', ({ world }) =>
    Effect.gen(function* () {
      const { client, kept, sent } = yield* library(world);
      const found = yield* client.FindProduct(inFrench);
      expect(found).toMatchObject({ fiberPer100: 0 });
      expect(kept()?.macrosFilled).toBe(false);
      yield* client.FindProduct(inFrench);
      expect(sent('complete')).toHaveLength(2);
    }),
  );
});

describe('searching products', () => {
  const text = 'fruit';

  it.effect('asks about each additive once for the whole page', () =>
    Effect.gen(function* () {
      const { client, sent } = yield* library({
        entries: [
          entryOf({ barcode: '1', name: 'Cerise', additives: 'e322,e330' }),
          entryOf({ barcode: '2', name: 'Fraise', additives: 'e330,e322' }),
          entryOf({ barcode: '3', name: 'Orange', additives: 'e471' }),
        ],
      });
      yield* client.SearchProducts({ text, language: 'fr' });
      expect(sent('additives')).toEqual([{ codes: ['e322', 'e330', 'e471'] }]);
    }),
  );

  it.effect('gives each product its own additives, in the order of its label', () =>
    Effect.gen(function* () {
      const [e250, e330] = [factsOf('e250', 'high'), factsOf('e330', 'none')];
      const { client } = yield* library({
        facts: [e250, e330],
        entries: [
          entryOf({ barcode: '1', name: 'Cerise', additives: 'e330,e250,e999' }),
          entryOf({ barcode: '2', name: 'Fraise', additives: 'e250' }),
        ],
      });
      const found = yield* client.SearchProducts({ text, language: 'fr' });
      expect(Arr.map(found, ({ additiveFacts }) => additiveFacts)).toEqual([
        [e330, e250, { code: 'e999', name: 'E999', risk: 'unknown', adi: null, sourceUrl: null }],
        [e250],
      ]);
    }),
  );

  it.effect('still answers when the additives cannot be read', () =>
    Effect.gen(function* () {
      const { client } = yield* library({ down: ['additives'], entries: [entryOf({ additives: 'e330' })] });
      const found = yield* client.SearchProducts({ text, language: 'fr' });
      expect(found).toMatchObject([
        { additiveFacts: [{ code: 'e330', risk: 'unread' }] },
      ]);
    }),
  );

  it.effect('asks nothing for a page without additives', () =>
    Effect.gen(function* () {
      const { calls, client } = yield* library({
        entries: [entryOf({ barcode: '1', name: 'Cerise' }), entryOf({ barcode: '2', name: 'Fraise', additives: '' })],
      });
      const found = yield* client.SearchProducts({ text, language: 'fr' });
      expect(found).toHaveLength(2);
      expect(calls).toEqual([{ op: 'search', args: { text } }]);
    }),
  );

  it.effect('shows twenty at most, the best known first, for the words without their margins', () =>
    Effect.gen(function* () {
      const entries = Arr.makeBy(25, (index) =>
        entryOf({ barcode: `${index}`, canonicalId: `${index}`, name: 'Fruit', brand: `${index}x`, scans: index }),
      );
      const { client, sent } = yield* library({ entries });
      const found = yield* client.SearchProducts({ text: '  fruit ', language: 'fr' });
      expect(Arr.map(found, (one) => one.barcode)).toEqual(Arr.makeBy(20, (index) => `${24 - index}`));
      expect(sent('search')).toEqual([{ text: 'fruit' }]);
    }),
  );
});

describe('better products', () => {
  it.effect('are those of its shelves, under one name, without the product itself', () =>
    Effect.gen(function* () {
      const { client, sent } = yield* library({ kept: fresh });
      const { nameEn, ...rye } = better(other);
      const found = yield* client.ProductAlternatives(inEnglish);
      expect(found).toEqual([{ ...rye, name: nameEn }]);
      expect(sent('alternatives')).toEqual([{ categories: ['breads'], grade: 'b' }]);
    }),
  );

  it.effect('are none, rather than a failure, when the shelves do not answer', () =>
    Effect.gen(function* () {
      const { client } = yield* library({ kept: fresh, down: ['shelf'] });
      const found = yield* client.ProductAlternatives(inFrench);
      expect(found).toEqual([]);
    }),
  );

  it.effect.each([{ nutriscoreGrade: null }, { categories: [] }])(
    'are not looked for when the product has %o',
    (fields) =>
      Effect.gen(function* () {
        const { client, sent } = yield* library({ kept: { ...fresh, product: { ...bread, ...fields } } });
        const found = yield* client.ProductAlternatives(inFrench);
        expect(found).toEqual([]);
        expect(sent('alternatives')).toEqual([]);
      }),
  );

  it.effect('are refused for a product nobody knows, and one nobody could look up', () =>
    Effect.gen(function* () {
      const unknown = yield* library();
      const refused = yield* unknown.client.ProductAlternatives(inFrench).pipe(Effect.flip);
      expect(refused).toEqual(ProductNotFound.make());
      const unread = yield* library({ down: ['product'] });
      const untold = yield* unread.client.ProductAlternatives(inFrench).pipe(Effect.flip);
      expect(untold).toEqual(away);
    }),
  );
});

describe('the catalogue a phone can hold', () => {
  it.effect('is described for each country, or missing', () =>
    Effect.gen(function* () {
      const { client } = yield* library();
      const found = yield* client.OfflineManifest({ country: 'fr' });
      expect(found).toEqual(manifest);
      const missing = yield* client.OfflineManifest({ country: 'us' });
      expect(missing).toBeNull();
    }),
  );
});

describe('whoever asks', () => {
  it.effect('is refused before anything is looked up when signed out or in a hurry', () =>
    Effect.gen(function* () {
      const out = yield* library({ session: Layer.succeed(Session, () => Unauthorized.make()) });
      const hurried = yield* library({ limit: Layer.succeed(Throttle, () => Throttled.make()) });
      const ask = ({ client }: typeof out) =>
        Effect.all(
          [
            client.FindProduct(inFrench).pipe(Effect.flip),
            client.SearchProducts({ text: 'pain', language: 'fr' }).pipe(Effect.flip),
            client.ProductAlternatives(inFrench).pipe(Effect.flip),
          ],
          { concurrency: 1 },
        );
      const signedOut = yield* ask(out);
      expect(signedOut).toEqual(Arr.replicate(Unauthorized.make(), 3));
      const tooSoon = yield* ask(hurried);
      expect(tooSoon).toEqual(Arr.replicate(Throttled.make(), 3));
      const unseen = yield* out.client.OfflineManifest({ country: 'fr' }).pipe(Effect.flip);
      expect(unseen).toEqual(Unauthorized.make());
      expect([...out.calls, ...hurried.calls]).toEqual([]);
    }),
  );

  it.effect('cannot send what no packaging carries, nor search for one letter', () =>
    Effect.gen(function* () {
      const { calls, client } = yield* library();
      const refusals = yield* Effect.all(
        [
          client.FindProduct({ barcode: '123', language: 'fr' }).pipe(Effect.sandbox, Effect.flip),
          client.ProductAlternatives({ barcode: 'pain', language: 'fr' }).pipe(Effect.sandbox, Effect.flip),
          client.SearchProducts({ text: ' p ', language: 'fr' }).pipe(Effect.sandbox, Effect.flip),
        ],
        { concurrency: 1 },
      );
      expect(Arr.map(refusals, Cause.pretty)).toEqual([
        expect.stringContaining('a barcode'),
        expect.stringContaining('a barcode'),
        expect.stringContaining('two characters or more'),
      ]);
      expect(calls).toEqual([]);
    }),
  );

  it.effect('is never named to the source, to the model or in what is kept', () =>
    Effect.gen(function* () {
      const { calls, client } = yield* library({
        source: { ...noFiber, additives: ['e330'] },
        macros: { proteinG: 1, carbG: 1, fatG: 1, fiberG: 7 },
      });
      yield* client.ProductAlternatives(inFrench);
      yield* client.FindProduct(inFrench);
      yield* client.SearchProducts({ text: 'pain', language: 'en' });
      yield* client.OfflineManifest({ country: 'fr' });

      const kept = {
        product: { ...noFiber, additives: ['e330'], fiberPer100: 7 },
        version: PRODUCT_VERSION,
        fetchedAt: now,
        macrosFilled: true,
      };
      expect(calls).toEqual([
        { op: 'product', args: { barcode } },
        { op: 'fetchProduct', args: { barcode } },
        { op: 'complete', args: { missing: ['fibres'] } },
        { op: 'saveProduct', args: kept },
        { op: 'alternatives', args: { categories: ['breads'], grade: 'b' } },
        { op: 'product', args: { barcode } },
        { op: 'additives', args: { codes: ['e330'] } },
        { op: 'search', args: { text: 'pain' } },
        { op: 'manifest', args: { country: 'fr' } },
      ]);
    }),
  );
});
