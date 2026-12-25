import { DatabaseSync } from 'node:sqlite';
import { gzipSync } from 'node:zlib';
import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Test from '@alchemy.run/test/Bun';
import type { Estimated } from '@gloups/domain/Ai/Estimation';
import type { CatalogueEntry, Product } from '@gloups/domain/rules/product';
import { BunServices } from '@effect/platform-bun';
import * as Alchemy from 'alchemy';
import { expect } from 'bun:test';
import { Array as Arr, Effect, FileSystem, Order, Record as Rec, Schema, Stream, String as Str } from 'effect';
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http';
import { build } from '../../scripts/catalogue/build.ts';
import { insertsOf, productsIn, removalsOf } from '../../scripts/catalogue/load.ts';
import { CatalogBucket } from '../../src/Library/CatalogBucket.ts';
import { LibraryDb } from '../../src/Library/LibraryDb.ts';
import LibraryProbe from './library.worker.ts';

const SKYR = '3033710065967';
const SHOT = 'https://images.openfoodfacts.org/images/products/303/front_fr.12.200.jpg';

const Stack = Alchemy.Stack(
  'LibraryProbe',
  { providers: Cloudflare.providers(), state: Alchemy.inMemoryState() },
  Effect.gen(function* () {
    const bucket = yield* CatalogBucket;
    const db = yield* LibraryDb;
    const { url } = yield* LibraryProbe;
    return { url: url.as<string>(), bucket: bucket.LogicalId, declared: bucket.Props, database: db.Props };
  }),
);

const { test, beforeAll, deploy } = Test.make({
  providers: Cloudflare.providers(),
  state: Alchemy.inMemoryState(),
  dev: true,
});
const stack = beforeAll(deploy(Stack), { timeout: 180_000 });

const ask = Effect.fnUntraced(function* (tag: string, input: Record<string, unknown> = {}) {
  const { url } = yield* stack;
  const response = yield* HttpClientRequest.post(new URL('/ports', url)).pipe(
    HttpClientRequest.bodyJsonUnsafe({ _tag: tag, ...input }),
    HttpClient.execute,
  );
  expect(response.status).toBe(200);
  return yield* response.json;
}, Effect.provide(FetchHttpClient.layer));

const get = Effect.fnUntraced(function* (status: number, path: string, headers: Record<string, string> = {}) {
  const { url } = yield* stack;
  const response = yield* HttpClientRequest.get(new URL(path, url)).pipe(
    HttpClientRequest.setHeaders(headers),
    HttpClient.execute,
  );
  expect(response.status).toBe(status);
  const body = yield* response.arrayBuffer;
  return { headers: response.headers, bytes: new Uint8Array(body) };
}, Effect.provide(FetchHttpClient.layer));

const library = (...statements: readonly string[]) => ask('Sql', { of: 'library', statements });

/** Puts these names in the national catalogue, each under its place in the list. */
const named = Effect.fnUntraced(function* (names: readonly string[]) {
  const values = Arr.map(names, (name, index) => `('${index}', '${Str.replaceAll(name, "'", "''")}', 100, 0, 'test')`);
  yield* library(
    'DELETE FROM entry',
    `INSERT INTO entry (barcode, name, kcal, organic, build) VALUES ${Arr.join(values, ', ')}`,
  );
});

const found = Effect.fnUntraced(function* (text: string) {
  const entries = (yield* ask('Search', { text })) as readonly CatalogueEntry[];
  return Arr.sort(
    Arr.map(entries, ({ name }) => name),
    Order.String,
  );
});

const askedOutside = Effect.map(ask('Asked'), (urls) => (urls as readonly string[]).length);

/** What it answers, whole. */
const is = <E, R>(asking: Effect.Effect<unknown, E, R>, expected: unknown) =>
  Effect.map(asking, (answered) => expect(answered).toEqual(expected));
/** What it answers, in part. */
const holds = <E, R>(asking: Effect.Effect<unknown, E, R>, expected: object) =>
  Effect.map(asking, (answered) => expect(answered).toMatchObject(expected));
const countOf = <E, R>(asking: Effect.Effect<readonly unknown[], E, R>) => Effect.map(asking, Arr.length);

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

const skyr: Product = {
  barcode: SKYR,
  name: 'Skyr nature',
  nameEn: 'Plain "skyr"',
  brand: null,
  kcalPer100: 64.5,
  proteinPer100: 11,
  carbPer100: 4,
  fatPer100: 0.2,
  fiberPer100: 0,
  alcoholPer100: 0,
  sugarsPer100: 4,
  satFatPer100: null,
  saltPer100: 0.05,
  nutriscoreGrade: 'a',
  nutriscorePoints: -2,
  novaGroup: 1,
  additives: ['e250'],
  organic: true,
  allergens: ['milk'],
  ingredients: 'Lait écrémé, ferments lactiques.',
  categories: ['en:skyr'],
  beverage: false,
  servingG: 150,
  packageG: null,
  imageUrl: SHOT,
};
const stored = { product: skyr, version: 6, fetchedAt: 1_780_000_000_000, macrosFilled: false };

test(
  'production keeps its bucket, and its library in the EU',
  Effect.gen(function* () {
    const { bucket, declared, database } = yield* deploy(Stack, { stage: 'prod' });
    expect({ bucket, declared }).toEqual({
      bucket: 'GloupsCatalog',
      declared: { jurisdiction: 'eu', locationHint: 'weur', forceDestroy: false },
    });
    expect(database).toMatchObject({ jurisdiction: 'eu' });
  }),
  { timeout: 120_000 },
);

test(
  'a search finds any part of a name, case and accents aside',
  Effect.gen(function* () {
    const paste = 'Pâte à tartiner aux noisettes du Piémont et au cacao maigre, sans huile de palme ajoutée';
    yield* named([paste, 'CRÈME BRÛLÉE', 'Lait']);
    yield* is(found('pate'), [paste]);
    yield* is(found('NOISETTES du'), [paste]);
    // Typed on a keyboard that sends the letter and its accent apart.
    yield* is(found(Str.normalize('NFD')('Crème brû')), ['CRÈME BRÛLÉE']);
    // 77 bytes, where a LIKE pattern stops at 50.
    const long = Str.slice(paste, 0, 71);
    expect(new TextEncoder().encode(long).byteLength).toBeGreaterThanOrEqual(74);
    yield* is(found(long), [paste]);
    yield* is(found('poisson'), []);
    yield* is(found('  '), []);
  }),
  { timeout: 60_000 },
);

test(
  'one or two letters find the names that start with them',
  Effect.gen(function* () {
    yield* named(['Thé vert', 'Eau', 'épinards', 'Épeautre', '100% cacao', 'a_b', '_b']);
    yield* is(found('t'), ['Thé vert']);
    yield* is(found('TH'), ['Thé vert']);
    yield* is(found('ép'), ['Épeautre', 'épinards']);
    yield* is(found('%'), []);
    yield* is(found('_b'), ['_b']);
    yield* is(found('\\'), []);
  }),
  { timeout: 60_000 },
);

test(
  'what someone types is text, never a way to ask',
  Effect.gen(function* () {
    yield* named(['Pain "maison"', 'Pain de mie', '100% cacao', '100 cacao', 'Étoile*', "L'eau"]);
    yield* is(found('"maison"'), ['Pain "maison"']);
    yield* is(found('"""'), []);
    yield* is(found('100%'), ['100% cacao']);
    yield* is(found('pai*'), []);
    yield* is(found('ile*'), ['Étoile*']);
    yield* is(found('pain OR cacao'), []);
    yield* is(found('name:pain'), []);
    yield* is(found("l'eau"), ["L'eau"]);
    yield* is(found('pain\0 de'), ['Pain de mie']);
  }),
  { timeout: 60_000 },
);

test(
  'a search leaves out what has no calories, and stops at 300',
  Effect.gen(function* () {
    yield* named(Arr.makeBy(320, (index) => `Nutella ${index}`));
    yield* is(countOf(found('nutella')), 300);
    yield* library('UPDATE entry SET kcal = 0 WHERE id > (SELECT min(id) + 1 FROM entry)');
    yield* is(countOf(found('nutella')), 2);
    yield* is(countOf(found('nu')), 2);
  }),
  { timeout: 60_000 },
);

test(
  "the owner's file loads into D1, whole and searchable",
  Effect.gen(function* () {
    const line = {
      code: '7',
      product_name: 'Pâte "d\'or"; 100%',
      brands: 'Ferme',
      countries_tags: 'en:france',
      nutriscore_grade: 'b',
      nova_group: '3',
      additives_tags: 'en:e250',
      labels_tags: 'en:organic',
      allergens: 'en:milk',
      serving_quantity: '15',
      product_quantity: '',
      image_small_url: SHOT,
      unique_scans_n: '12',
      'energy-kcal_100g': '539.5',
      proteins_100g: '6',
      carbohydrates_100g: '57',
      fat_100g: '31',
      fiber_100g: '',
      sugars_100g: '56',
      'saturated-fat_100g': '10.6',
      salt_100g: '0.1',
    };
    const fs = yield* FileSystem.FileSystem;
    const file = yield* fs.makeTempFileScoped();
    const lines = Stream.make(Arr.join(Rec.keys(line), '\t'), Arr.join(Rec.values(line), '\t'));
    yield* build({ target: file, country: 'fr', lines, additives: [] });
    const statements = yield* Effect.acquireUseRelease(
      Effect.sync(() => new DatabaseSync(file)),
      (database) => Effect.sync(() => Arr.fromIterable(insertsOf(productsIn(database)))),
      (database) => Effect.sync(() => database.close()),
    );
    yield* named(['Gone since']);
    yield* library(...statements, ...removalsOf(['0']));
    yield* is(found('gone'), []);
    yield* is(found('pate'), [line.product_name]);
    yield* is(ask('Entry', { barcode: '7' }), {
      barcode: '7',
      name: line.product_name,
      brand: 'Ferme',
      kcal: 539.5,
      protein: 6,
      carb: 57,
      fat: 31,
      fiber: null,
      sugars: 56,
      satFat: 10.6,
      salt: 0.1,
      grade: 'b',
      nova: 3,
      additives: 'e250',
      allergens: 'milk',
      organic: true,
      servingG: 15,
      packageG: null,
      imageUrl: SHOT,
      canonicalId: '7',
      scans: 12,
    });
    yield* is(ask('Entry', { barcode: '8' }), null);
  }).pipe(Effect.scoped, Effect.provide(BunServices.layer)),
  { timeout: 60_000 },
);

test(
  'a product is kept as it was given, with both its names, until it is replaced',
  Effect.gen(function* () {
    // One that no other test keeps, whatever their order.
    const barcode = '20000707';
    const first = { ...stored, product: { ...skyr, barcode } };
    yield* is(ask('Product', { barcode }), null);
    yield* ask('SaveProduct', { product: first });
    yield* is(ask('Product', { barcode }), first);
    const later = { ...first, product: { ...first.product, nameEn: null, proteinPer100: 12 }, macrosFilled: true };
    yield* ask('SaveProduct', { product: later });
    yield* is(ask('Product', { barcode }), later);
    // Kept by a version that knew less of a product.
    yield* library(`UPDATE product SET stored = json_remove(stored, '$.product.novaGroup') WHERE barcode = '${barcode}'`);
    yield* is(ask('Product', { barcode }), null);
  }),
  { timeout: 60_000 },
);

test(
  'the outside source says what a product is, that there is none, or nothing at all',
  Effect.gen(function* () {
    yield* holds(ask('FetchProduct', { barcode: SKYR }), { name: 'Skyr nature', nameEn: 'Skyr Nature' });
    yield* is(ask('FetchProduct', { barcode: '0000000000000' }), null);
    yield* is(ask('FetchProduct', { barcode: '9999999999994' }), { failure: 'CatalogueUnavailable' });
    yield* holds(ask('Alternatives', { categories: ['en:skyr'], grade: 'c' }), [
      { barcode: '1111111111111', name: 'Skyr vanille' },
    ]);
  }),
  { timeout: 60_000 },
);

test(
  "an additive's verdict is asked for once, and one nobody could be asked about is said to be unread",
  Effect.gen(function* () {
    const nitrite = { code: 'e250', name: 'Sodium nitrite', risk: 'unknown', adi: null, sourceUrl: null };
    const before = yield* askedOutside;
    yield* is(ask('Additives', { codes: [] }), { known: [], unread: [] });
    yield* is(ask('Additives', { codes: ['e250', 'e250'] }), { known: [nitrite], unread: [] });
    yield* is(ask('Additives', { codes: ['e250'] }), { known: [nitrite], unread: [] });
    yield* is(askedOutside, before + 1);
    yield* is(ask('Additives', { codes: ['e999', 'e250'] }), { known: [nitrite], unread: ['e999'] });
    // More than the 100 values one statement may carry.
    const many = Arr.makeBy(150, (index) => `x${index}`);
    yield* holds(ask('Additives', { codes: [...many, 'e250'] }), { unread: [] });
  }),
  { timeout: 60_000 },
);

test(
  'an estimate is shared until it no longer reads as one',
  Effect.gen(function* () {
    const estimated: Estimated = {
      model: 'model-a',
      estimation: {
        title: "L'omelette",
        mealType: 'lunch',
        uncertainty: 0.2,
        notFood: false,
        scale: '',
        items: [
          {
            name: 'Œuf',
            quantity: 2,
            unit: 'pièces',
            grams: 100,
            ciqualCode: null,
            hidden: false,
            kcal: 140,
            proteinG: 12.5,
            carbG: 0.7,
            fatG: 9.8,
            fiberG: 0,
            alcoholG: 0,
            alternatives: [],
            confidence: 0.9,
          },
        ],
      },
    };
    yield* is(ask('ReadEstimate', { key: 'a' }), null);
    yield* ask('WriteEstimate', { key: 'a', value: estimated });
    yield* is(ask('ReadEstimate', { key: 'a' }), estimated);
    yield* library(`UPDATE estimate SET estimated = json_remove(estimated, '$.estimation.scale')`);
    yield* is(ask('ReadEstimate', { key: 'a' }), null);
    yield* ask('WriteEstimate', { key: 'a', value: { ...estimated, model: 'model-b' } });
    yield* is(ask('ReadEstimate', { key: 'a' }), { ...estimated, model: 'model-b' });
    // The answer someone waits for never fails with its copy.
    yield* library('ALTER TABLE estimate RENAME TO away');
    yield* is(ask('ReadEstimate', { key: 'a' }), null);
    yield* ask('WriteEstimate', { key: 'a', value: estimated });
    yield* library('ALTER TABLE away RENAME TO estimate');
  }),
  { timeout: 60_000 },
);

test(
  'a picture is fetched once, small or in full, and needs no session',
  Effect.gen(function* () {
    yield* named(['Skyr']);
    yield* library(`UPDATE entry SET barcode = '20000691', "imageUrl" = '${SHOT}'`);
    yield* ask('SaveProduct', { product: stored });
    const before = yield* askedOutside;
    // One address from the national catalogue, the other from a product kept.
    for (const barcode of ['20000691', SKYR]) {
      for (const _ of ['fetched', 'kept']) {
        const small = yield* get(200, `/catalog/image/${barcode}`);
        expect(Arr.fromIterable(small.bytes)).toEqual([1, 2, 3]);
        expect(small.headers['content-type']).toBe('image/jpeg');
        expect(small.headers['cache-control']).toBe('public, max-age=2592000, immutable');
      }
    }
    const full = yield* get(200, `/catalog/image/${SKYR}?size=full`);
    expect(Arr.fromIterable(full.bytes)).toEqual([4, 5, 6, 7]);
    yield* is(askedOutside, before + 3);
    yield* get(404, '/catalog/image/0000000000000');
    yield* get(400, '/catalog/image/abc');
  }),
  { timeout: 60_000 },
);

const toJson = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

test(
  'a phone downloads the catalogue of its country, gzipped once',
  Effect.gen(function* () {
    const signedIn = { authorization: 'Bearer sam' };
    const file = '/catalog/offline/catalog.sqlite?country=us';
    const changes = '/catalog/offline/delta.json?country=us';
    const put = (name: string, bytes: Uint8Array) => ask('Put', { key: `offline/${name}`, base64: base64(bytes) });
    const plain = new TextEncoder().encode(Str.repeat('a catalogue ', 5000));
    const manifest = { version: 'v2', products: 2, bytes: 90, plainBytes: plain.byteLength, country: 'us' };
    const say = Effect.fnUntraced(function* (value: unknown) {
      const json = yield* toJson(value);
      yield* put('catalog-us.json', new TextEncoder().encode(json));
    });

    yield* put('catalog-us.sqlite.gz', gzipSync(plain));
    yield* put('catalog-us.delta.json.gz', gzipSync('{"removed":[]}'));
    // The build is not there before its manifest is.
    yield* get(404, file, signedIn);
    yield* is(ask('Manifest', { country: 'us' }), null);

    // As the first builds wrote it, saying nothing of what changed.
    yield* say(manifest);
    yield* is(ask('Manifest', { country: 'us' }), { ...manifest, delta: null });
    yield* get(404, changes, signedIn);
    const sent = yield* get(200, file, signedIn);
    expect(sent.bytes).toEqual(plain);
    expect(sent.headers['content-encoding']).toBe('gzip');
    expect(sent.headers['content-type']).toBe('application/vnd.sqlite3');
    expect(sent.headers['cache-control']).toBe('private, max-age=3600');

    yield* say({ ...manifest, delta: { from: 'v1', bytes: 30 } });
    yield* holds(ask('Manifest', { country: 'us' }), { delta: { from: 'v1', bytes: 30 } });
    const changed = yield* get(200, changes, signedIn);
    expect(new TextDecoder().decode(changed.bytes)).toBe('{"removed":[]}');

    yield* get(401, file);
    yield* get(404, '/catalog/offline/catalog.sqlite?country=fr', signedIn);
    yield* get(400, '/catalog/offline/catalog.sqlite?country=de', signedIn);
    yield* get(400, '/catalog/offline/catalog.sqlite', signedIn);
  }),
  { timeout: 60_000 },
);

test(
  "a call to the model is counted, as nobody's once the account is gone",
  Effect.gen(function* () {
    const accounts = (...statements: readonly string[]) => ask('Sql', { of: 'accounts', statements });
    const spend = {
      person: 'sam',
      purpose: 'photo',
      model: 'model-a',
      inputTokens: 1200,
      outputTokens: 300,
      cachedTokens: 1000,
      cacheWriteTokens: 100,
      costUsd: 0.0123,
      durationMs: 4200.6,
    };
    const { person: _, ...counted } = { ...spend, durationMs: 4201 };
    yield* accounts('CREATE TABLE "user" (id text PRIMARY KEY)', `INSERT INTO "user" VALUES ('sam')`);
    yield* ask('Spend', { spend });
    yield* ask('Spend', { spend: { ...spend, person: 'gone' } });
    yield* ask('Spend', { spend: { ...spend, person: null } });
    const rows = (yield* accounts('SELECT * FROM ai_spend ORDER BY "userId" DESC')) as readonly {
      readonly id: string;
      readonly createdAt: number;
    }[];
    expect(rows).toMatchObject([
      { userId: 'sam', ...counted },
      { userId: null, ...counted },
      { userId: null, ...counted },
    ]);
    expect(Arr.dedupe(Arr.map(rows, ({ id }) => id))).toHaveLength(3);
    expect(rows[0]?.createdAt).toBeGreaterThan(1_700_000_000_000);

    yield* accounts(`DELETE FROM "user"`);
    yield* is(accounts('SELECT count(*) AS kept, count("userId") AS named FROM ai_spend'), [
      { kept: 3, named: 0 },
    ]);
    // The answer someone waits for never fails with its bill.
    yield* accounts('DROP TABLE ai_spend');
    yield* ask('Spend', { spend });
  }),
  { timeout: 60_000 },
);
