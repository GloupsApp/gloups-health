import { Database } from 'bun:sqlite';
import { gzipSync } from 'node:zlib';
import { fromApiToken } from '@distilled.cloud/cloudflare/Credentials';
import { BunServices } from '@effect/platform-bun';
import { OfflineCountry as Downloaded } from '@gloups/contracts';
import { OfflineCountry } from '@gloups/domain/Catalogue.external';
import { afterAll, beforeEach, describe, expect, it } from 'bun:test';
import {
  Array as Arr,
  ConfigProvider,
  DateTime,
  Effect,
  FileSystem,
  Path,
  Predicate,
  Record as Rec,
  Redacted,
  Schema,
  type Scope,
  Stream,
  String as Str,
} from 'effect';
import { Command } from 'effect/cli';
import { FetchHttpClient } from 'effect/http';
import { TestClock } from 'effect/testing';
import { build } from '../../scripts/catalogue/build.ts';
import { loadCommand } from '../../scripts/catalogue/load.ts';

const ACCOUNT = '00000000000000000000000000000000';
const DATABASE = '11111111-1111-4111-8111-111111111111';

/** The library's database, and what Cloudflare was sent to put in it. */
let library: Database;
let sent: string[] = [];

const migrated = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const sql = yield* fs.readFileString(`${import.meta.dirname}/../../migrations/library/0001_library.sql`);
  const database = new Database(':memory:');
  database.run(sql);
  return database;
}).pipe(Effect.provide(BunServices.layer));

const Asked = Schema.fromJsonString(Schema.Struct({ sql: Schema.String }));

/** What a load wrote, as Cloudflare counts it: the row, and one more for each of its indexes. */
const ROWS_EACH = 4;

/** A figure that Bun's SQLite writes in JSON with 15 digits, and Cloudflare's with the 17 that say it whole. */
const LONG = '39.436619718309856';
const asCloudflareWrites = (value: unknown) =>
  Predicate.isString(value) ? Str.replaceAll('39.4366197183099', LONG)(value) : value;
type Row = Readonly<Record<string, unknown>>;

/** Cloudflare's database, asked over HTTP. */
const answer = Effect.fnUntraced(function* (request: Request) {
  const { pathname } = new URL(request.url);
  if (pathname !== `/accounts/${ACCOUNT}/d1/database/${DATABASE}/query`) return new Response(null, { status: 404 });
  const text = yield* Effect.promise(() => request.text());
  const { sql } = yield* Schema.decodeEffect(Asked)(text);
  const isRead = Str.startsWith(sql, 'SELECT');
  if (!isRead) sent = Arr.append(sent, sql);
  const rows = isRead ? Arr.map(library.query<Row, []>(sql).all(), Rec.map(asCloudflareWrites)) : [];
  const changes = isRead ? 0 : library.query(sql).run().changes;
  return Response.json({
    success: true,
    errors: [],
    messages: [],
    result: [{ success: true, results: rows, meta: { rows_written: changes * ROWS_EACH } }],
  });
});

const cloudflare = Bun.serve({ port: 0, fetch: (request) => Effect.runPromise(answer(request)) });
afterAll(() => cloudflare.stop(true));

const HEADER = [
  'code',
  'product_name',
  'brands',
  'countries_tags',
  'nutriscore_grade',
  'nova_group',
  'additives_tags',
  'labels_tags',
  'allergens',
  'serving_quantity',
  'product_quantity',
  'image_small_url',
  'unique_scans_n',
  'energy-kcal_100g',
  'proteins_100g',
  'carbohydrates_100g',
  'fat_100g',
  'fiber_100g',
  'sugars_100g',
  'saturated-fat_100g',
  'salt_100g',
] as const;

type Line = Partial<Record<(typeof HEADER)[number], string>>;

const product = (code: string, name: string, line: Line = {}): Line => ({
  code,
  product_name: name,
  countries_tags: 'en:belgium,en:france',
  'energy-kcal_100g': '100',
  ...line,
});

const tsv = (lines: readonly Line[]) => [
  Arr.join(HEADER, '\t'),
  ...Arr.map(lines, (line) => Arr.join(Arr.map(HEADER, (name) => line[name] ?? ''), '\t')),
];

const E250 = { code: 'e250', name: 'Sodium nitrite', risk: 'high', adi: '0.07', sourceUrl: null } as const;

/** Builds a catalogue from these lines on this day, and hands over its file. */
const built = Effect.fnUntraced(function* (
  lines: readonly Line[],
  options: { readonly day?: string; readonly country?: OfflineCountry } = {},
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* fs.makeTempDirectoryScoped();
  const target = path.join(directory, 'catalogue.sqlite');
  const day = DateTime.makeUnsafe(options.day ?? '2026-12-01');
  yield* TestClock.setTime(day.epochMilliseconds);
  const counts = yield* build({
    target,
    country: options.country ?? 'fr',
    lines: Stream.fromIterable(tsv(lines)),
    additives: [E250],
  });
  return { target, counts };
}, Effect.provide(TestClock.layer()));

const rowsOf = (file: string, sql: string) =>
  Effect.acquireUseRelease(
    Effect.sync(() => new Database(file, { readonly: true })),
    (database) => Effect.sync(() => database.query(sql).all()),
    (database) => Effect.sync(() => database.close()),
  );

/** The owner loads that file. */
const load = Effect.fnUntraced(
  function* (file: string, ...flags: readonly string[]) {
    const fs = yield* FileSystem.FileSystem;
    const plain = yield* fs.readFile(file);
    yield* fs.writeFile(`${file}.gz`, gzipSync(plain));
    yield* Command.runWith(loadCommand, { version: 'test' })(['--database', DATABASE, '--file', `${file}.gz`, ...flags]);
  },
  Effect.provide([
    fromApiToken({ apiToken: Redacted.make('synthetic'), apiBaseUrl: Str.replace(cloudflare.url.href, /\/$/, '') }),
    FetchHttpClient.layer,
    ConfigProvider.layer(ConfigProvider.fromEnv({ env: { CLOUDFLARE_ACCOUNT_ID: ACCOUNT } })),
  ]),
);

const run = <A, E>(test: Effect.Effect<A, E, FileSystem.FileSystem | Path.Path | BunServices.BunServices | Scope.Scope>) =>
  Effect.runPromise(test.pipe(Effect.scoped, Effect.provide(BunServices.layer)));

const found = (text: string) =>
  library
    .query<{ readonly name: string }, [string]>(
      'SELECT name FROM entry WHERE id IN (SELECT rowid FROM entry_search WHERE entry_search MATCH ?) ORDER BY name',
    )
    .all(`"${text}"`);

describe('building the catalogue phones hold', () => {
  it('keeps what is sold in the country and can fill a page', () =>
    run(
      Effect.gen(function* () {
        const { target, counts } = yield* built([
          product('1', 'Pâte à tartiner', {
            brands: 'Danone, Autre',
            nutriscore_grade: 'a',
            nova_group: '4',
            additives_tags: 'en:e250,en:e330',
            allergens: 'en:milk,fr:soja',
            labels_tags: 'en:organic',
            serving_quantity: '15',
            unique_scans_n: '12.0',
          }),
          product('2', 'Without calories', { 'energy-kcal_100g': '' }),
          product('3', ' '),
          product('4', 'Sold elsewhere', { countries_tags: 'en:france-islands,en:united-states' }),
          product('5', 'Ungraded', { nutriscore_grade: 'not-applicable' }),
        ]);
        expect(counts).toEqual({ products: 2, skipped: 2 });
        const rows = yield* rowsOf(
          target,
          `select barcode, name, brand, kcal, grade, nova, additives, allergens, organic, serving, package, scans
           from products order by id`,
        );
        expect(rows).toEqual([
          {
            barcode: '1',
            name: 'Pâte à tartiner',
            brand: 'Danone',
            kcal: 100,
            grade: 'a',
            nova: 4,
            additives: 'e250,e330',
            allergens: 'milk,soja',
            organic: 1,
            serving: 15,
            package: null,
            scans: 12,
          },
          expect.objectContaining({ barcode: '5', grade: null, organic: 0 }),
        ]);
        const additives = yield* rowsOf(target, 'select code, name, risk, adi, source_url from additives');
        expect(additives).toEqual([
          { code: 'e250', name: 'Sodium nitrite', risk: 'high', adi: '0.07', source_url: null },
        ]);
        const meta = yield* rowsOf(target, 'select key, value from meta order by key');
        expect(meta).toEqual([
          { key: 'builtAt', value: '2026-12-01T00:00:00.000Z' },
          { key: 'country', value: 'fr' },
          { key: 'products', value: '2' },
        ]);
      }),
    ));

  it('finds a name by its first letters, accents aside, after a change too', () =>
    run(
      Effect.gen(function* () {
        const { target } = yield* built([product('1', 'Pâte à tartiner'), product('2', 'Lait')]);
        const search = (text: string) =>
          rowsOf(
            target,
            `select name from products where id in (select rowid from products_fts where products_fts match '${text}*')`,
          );
        const before = yield* search('pate');
        expect(before).toEqual([{ name: 'Pâte à tartiner' }]);
        yield* Effect.acquireUseRelease(
          Effect.sync(() => new Database(target)),
          (database) => Effect.sync(() => database.run("update products set name = 'Crème' where barcode = '1'")),
          (database) => Effect.sync(() => database.close()),
        );
        const old = yield* search('pate');
        const now = yield* search('creme');
        expect([old, now]).toEqual([[], [{ name: 'Crème' }]]);
      }),
    ));

  it('stops on an export that lacks a column, or holds nothing of the country', () =>
    run(
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const target = yield* fs.makeTempFileScoped();
        const lines = Stream.make('code\tproduct_name');
        const missing = yield* Effect.flip(build({ target, country: 'fr', lines, additives: [] }));
        expect(missing.message).toStartWith('The export has no column brands,');
        const nothing = yield* Effect.flip(built([product('1', 'Lait')], { country: 'us' }));
        expect(nothing.message).toBe('The export holds no product of this country');
      }),
    ));
});

describe('loading the catalogue into the database', () => {
  beforeEach(() =>
    migrated.pipe(
      Effect.map((empty) => {
        library = empty;
        sent = [];
      }),
      Effect.runPromise,
    ),
  );

  it('puts every product there as the file has it', () =>
    run(
      Effect.gen(function* () {
        const { target } = yield* built([
          product('1', "L'Été; \"100%\" -- d'or", { brands: 'Ferme', sugars_100g: '0.1', image_small_url: 'https://x/1' }),
          product('2', 'Lait'),
        ]);
        yield* load(target);
        expect(library.query('SELECT * FROM entry ORDER BY id').all()).toEqual([
          expect.objectContaining({
            barcode: '1',
            name: "L'Été; \"100%\" -- d'or",
            brand: 'Ferme',
            sugars: 0.1,
            satFat: null,
            organic: 0,
            imageUrl: 'https://x/1',
            canonicalId: '1',
          }),
          expect.objectContaining({ barcode: '2', brand: null }),
        ]);
        expect(found('ete')).toHaveLength(1);
      }),
    ));

  it('names a group of duplicates after the one someone would recognise', () =>
    run(
      Effect.gen(function* () {
        const cola = { brands: 'Bulle', product_quantity: '500' };
        const { target } = yield* built([
          product('1', 'BTE 50CL BULLE MANGO LOC', cola),
          product('2', 'Bulle Mango Loco', { ...cola, unique_scans_n: '9' }),
          product('3', 'Bulle Cherry', cola),
          // Without a brand, a product stands for itself.
          product('4', 'Mango loco'),
        ]);
        yield* load(target);
        expect(library.query('SELECT barcode, "canonicalId" FROM entry ORDER BY barcode').values()).toEqual([
          ['1', '2'],
          ['2', '2'],
          ['3', '3'],
          ['4', '4'],
        ]);
      }),
    ));

  it('replaces what changed and removes what is gone, in the search too', () =>
    run(
      Effect.gen(function* () {
        const before = yield* built([product('1', 'Pâte'), product('2', 'Lait entier'), product('3', 'Beurre')]);
        yield* load(before.target);
        const after = yield* built([product('3', 'Beurre', { 'energy-kcal_100g': '750' }), product('1', 'Crème')], {
          day: '2026-12-08',
        });
        yield* load(after.target);

        expect(library.query('SELECT barcode, name, kcal FROM entry ORDER BY barcode').values()).toEqual([
          ['1', 'Crème', 100],
          ['3', 'Beurre', 750],
        ]);
        expect([found('pate'), found('lait'), found('creme'), found('beurre')]).toEqual([
          [],
          [],
          [{ name: 'Crème' }],
          [{ name: 'Beurre' }],
        ]);
        library.run("INSERT INTO entry_search (entry_search, rank) VALUES ('integrity-check', 1)");
      }),
    ));

  it('sends a large catalogue in parts, and no statement longer than Cloudflare takes', () =>
    run(
      Effect.gen(function* () {
        const { target } = yield* built(
          Arr.makeBy(20_000, (index) =>
            product(String(index), `Produit ${index} ${Str.repeat('é', 60)}`, {
              image_small_url: `https://images.openfoodfacts.org/images/products/${Str.repeat('0', 120)}/${index}.jpg`,
            }),
          ),
        );
        yield* load(target, '--rows', '1000000');
        expect(library.query('SELECT count(*) FROM entry').values()).toEqual([[20_000]]);
        expect(sent.length).toBeGreaterThan(1);
        const tooLong = Arr.filter(sent, (sql) => new TextEncoder().encode(sql).byteLength > 100_000);
        expect(tooLong).toHaveLength(0);
      }),
    ));

  it('stops at its rows of the day, and goes on the next with the most scanned first', () =>
    run(
      Effect.gen(function* () {
        const { target } = yield* built(
          Arr.makeBy(2000, (index) =>
            product(String(index), `Produit ${index} ${Str.repeat('é', 60)}`, { unique_scans_n: String(index) }),
          ),
        );
        const count = () => library.query<{ readonly n: number }, []>('SELECT count(*) AS n FROM entry').get()?.n ?? 0;
        yield* load(target, '--rows', '100');
        const first = count();
        expect(first).toBeLessThan(2000);
        expect(library.query('SELECT min(scans) FROM entry').values()).toEqual([[2000 - first]]);

        yield* load(target, '--rows', '100');
        expect(count()).toBeGreaterThan(first);
        yield* load(target);
        expect(count()).toBe(2000);

        // All of it is there: nothing is written again.
        sent = [];
        yield* load(target);
        expect(sent).toEqual([]);
      }),
    ));

  it('writes a figure of many digits once, however each side writes it', () =>
    run(
      Effect.gen(function* () {
        const { target } = yield* built([product('1', 'Soupe', { 'energy-kcal_100g': LONG })]);
        yield* load(target);
        expect(library.query('SELECT kcal FROM entry').values()).toEqual([[Number(LONG)]]);
        sent = [];
        yield* load(target);
        expect(sent).toEqual([]);
      }),
    ));

  it("refuses another country's file, which would empty the search", () =>
    run(
      Effect.gen(function* () {
        const { target } = yield* built([product('1', 'Milk', { countries_tags: 'en:united-states' })], {
          country: 'us',
        });
        const exit = yield* Effect.exit(load(target));
        expect(exit._tag).toBe('Failure');
        expect(sent).toEqual([]);
      }),
    ));
});

/** The domain says which there are, the contracts which can be fetched, and neither knows the other. */
it('every country with a catalogue can be downloaded, and no other', () => {
  expect(Downloaded.literals).toEqual(OfflineCountry.literals);
});
