/**
 * Builds the offline catalogue of one country, for phones to download and for
 * `load.ts` to put in the API's database.
 *
 * Reads the Open Food Facts export as it arrives, keeps the products sold in
 * the country and the dozen columns a product's page needs, and writes a SQLite
 * file the phone opens as it is. The export is over a gigabyte: it is never held.
 *
 *   bun packages/gloups-server/scripts/catalogue/build.ts                  # France
 *   bun packages/gloups-server/scripts/catalogue/build.ts --country us
 *
 * The files land in `.catalog`, or where GLOUPS_CATALOG_DIR says. Phones find
 * them under `offline/` in the catalogue's bucket: send the catalogue first and
 * its manifest, the .json, last.
 */
import { DatabaseSync } from 'node:sqlite';
import { createGunzip, createGzip } from 'node:zlib';
import { BunRuntime, BunServices } from '@effect/platform-bun';
import { OfflineCountry } from '@gloups/domain/Catalogue.external';
import type { AdditiveFacts } from '@gloups/domain/rules/product';
import {
  Array as Arr,
  Config,
  Console,
  DateTime,
  Effect,
  FileSystem,
  Path,
  pipe,
  Record as Rec,
  Schema,
  Stream,
  String as Str,
} from 'effect';
import { Command, Flag } from 'effect/cli';
import { FetchHttpClient, HttpClient, HttpClientResponse } from 'effect/http';
import { ManifestFile, offlineFiles } from '../../src/Library/OfflineCatalogue.ts';
import { AdditiveTaxonomy, askingOpenFoodFacts, toAdditiveFacts } from '../../src/Library/OpenFoodFacts.ts';
import { throughZlib } from './zlib-stream.ts';

const EXPORT_URL = 'https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz';
/** Every additive with its verdict, in one file. */
const ADDITIVES_URL = 'https://static.openfoodfacts.org/data/taxonomies/additives.json';

/** How the export tags a product sold in each country. */
const EXPORT_TAG: Record<OfflineCountry, string> = { fr: 'en:france', us: 'en:united-states' };

/** The columns read, out of the 211 the export has. */
const COLUMNS = [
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
type Column = (typeof COLUMNS)[number];

/** The search index points at rows by number, and an id that is the rowid survives the final vacuum. */
const SCHEMA = `
create table products (
  id integer primary key,
  barcode text not null unique,
  name text not null,
  brand text,
  kcal real not null,
  protein real,
  carb real,
  fat real,
  fiber real,
  sugars real,
  satfat real,
  salt real,
  grade text,
  nova integer,
  additives text,
  allergens text,
  organic integer not null default 0,
  serving real,
  package real,
  image text,
  scans integer
);
create table meta (key text primary key, value text not null);
create table additives (
  code text primary key,
  name text not null,
  risk text not null,
  adi text,
  source_url text
);
`;

/**
 * Word prefixes, accents folded, no positions kept: "pate" finds "Pâte à
 * tartiner" and the index stays a fraction of what trigrams would weigh on a
 * phone. The triggers keep it in step with the delete-then-insert a delta does.
 */
const SEARCH_INDEX = `
create virtual table products_fts using fts5(
  name,
  content = 'products',
  content_rowid = 'id',
  tokenize = 'unicode61 remove_diacritics 2',
  detail = none
);
insert into products_fts (products_fts) values ('rebuild');
create trigger products_fts_insert after insert on products begin
  insert into products_fts (rowid, name) values (new.id, new.name);
end;
create trigger products_fts_delete after delete on products begin
  insert into products_fts (products_fts, rowid, name) values ('delete', old.id, old.name);
end;
create trigger products_fts_update after update of name on products begin
  insert into products_fts (products_fts, rowid, name) values ('delete', old.id, old.name);
  insert into products_fts (rowid, name) values (new.id, new.name);
end;
insert into products_fts (products_fts) values ('optimize');
`;

export class BuildStopped extends Schema.TaggedError<BuildStopped, { readonly brand: unique symbol }>()(
  'BuildStopped',
  { message: Schema.String },
) {}

function number(value: string): number | null {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

const cut = (value: string, max: number) => Str.slice(Str.trim(value), 0, max);

/** Tags come prefixed by language; only the bare word is ever shown. */
function tags(value: string, prefix: RegExp): string | null {
  const bare = pipe(
    Str.split(value, ','),
    Arr.map((tag) => Str.replace(Str.trim(tag), prefix, '')),
    Arr.filter(Str.isNonEmpty),
  );
  return bare.length === 0 ? null : Arr.join(bare, ',');
}

/** Compared tag by tag: a country whose tag starts another one's never takes its products. */
const soldIn = (countries: string, country: OfflineCountry) =>
  Arr.some(Str.split(countries, ','), (tag) => Str.trim(tag) === EXPORT_TAG[country]);

/** A product's row, or null for one without a name or calories, which cannot fill a page. */
function toRow(cell: (column: Column) => string) {
  const barcode = Str.trim(cell('code'));
  const name = cut(cell('product_name'), 80);
  const kcal = number(cell('energy-kcal_100g'));
  if (barcode === '' || name === '' || kcal === null) return null;
  const grade = cell('nutriscore_grade');
  // How many phones have scanned it: the shelf's own answer to which of three
  // identical products is the real one.
  const scans = number(cell('unique_scans_n'));
  return [
    barcode,
    name,
    cut(Str.split(cell('brands'), ',')[0], 40) || null,
    kcal,
    number(cell('proteins_100g')),
    number(cell('carbohydrates_100g')),
    number(cell('fat_100g')),
    number(cell('fiber_100g')),
    number(cell('sugars_100g')),
    number(cell('saturated-fat_100g')),
    number(cell('salt_100g')),
    /^[a-e]$/.test(grade) ? grade : null,
    number(cell('nova_group')),
    tags(cell('additives_tags'), /^en:/),
    tags(cell('allergens'), /^[a-z]{2}:/),
    Str.includes(cell('labels_tags'), 'organic') ? 1 : 0,
    number(cell('serving_quantity')),
    number(cell('product_quantity')),
    Str.trim(cell('image_small_url')) || null,
    scans === null ? null : Math.round(scans),
  ];
}

export interface BuildInput<E, R> {
  /** The file to write. */
  readonly target: string;
  readonly country: OfflineCountry;
  /** The export, whose first line names its columns. */
  readonly lines: Stream.Stream<string, E, R>;
  readonly additives: readonly AdditiveFacts[];
}

/** Writes the catalogue, and answers how many products it holds and how many could not fill a page. */
export const build = Effect.fnUntraced(function* <E, R>({ target, country, lines, additives }: BuildInput<E, R>) {
  const database = yield* Effect.acquireRelease(
    Effect.sync(() => new DatabaseSync(target)),
    (open) => Effect.sync(() => open.close()),
  );
  // A build that stops is thrown away, so nothing is kept to recover from.
  database.exec('pragma journal_mode = off; pragma synchronous = off;');
  database.exec(SCHEMA);

  const addFacts = database.prepare(
    'insert or replace into additives (code, name, risk, adi, source_url) values (?, ?, ?, ?, ?)',
  );
  for (const facts of additives) addFacts.run(facts.code, facts.name, facts.risk, facts.adi, facts.sourceUrl);

  const insert = database.prepare(
    `insert or replace into products
     (barcode, name, brand, kcal, protein, carb, fat, fiber, sugars, satfat, salt,
      grade, nova, additives, allergens, organic, serving, package, image, scans)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  let header: Record<string, number> | undefined;
  let skipped = 0;
  const readLine = Effect.fnUntraced(function* (line: string) {
    const cells = Str.split(line, '\t');
    if (header === undefined) {
      const named = Rec.fromEntries(Arr.map(cells, (name, position) => [name, position] as const));
      const missing = Arr.filter(COLUMNS, (column) => named[column] === undefined);
      if (missing.length > 0) {
        return yield* BuildStopped.make({ message: `The export has no column ${Arr.join(missing, ', ')}` });
      }
      header = named;
      return;
    }
    const at = header;
    const cell = (column: Column) => cells[at[column] ?? -1] ?? '';
    if (!soldIn(cell('countries_tags'), country)) return;
    const row = toRow(cell);
    if (row === null) skipped += 1;
    else insert.run(...row);
  });

  database.exec('begin');
  yield* Stream.runForEach(lines, readLine);
  database.exec('commit');

  const { products } = database.prepare('select count(*) as products from products').get() as { products: number };
  // An export cut short or changed beyond reading would empty every phone, then the database.
  if (products === 0) return yield* BuildStopped.make({ message: 'The export holds no product of this country' });

  // Built in one pass once every row is in: cheaper than a trigger per insert.
  database.exec(SEARCH_INDEX);
  const now = yield* DateTime.now;
  const meta = database.prepare('insert into meta (key, value) values (?, ?)');
  meta.run('country', country);
  meta.run('builtAt', DateTime.formatIso(now));
  meta.run('products', String(products));
  database.exec('vacuum');
  return { products, skipped };
}, Effect.scoped);

const main = Effect.fn('build')(function* ({ country }: { readonly country: OfflineCountry }) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const http = yield* Effect.map(HttpClient.HttpClient, askingOpenFoodFacts);
  const source = HttpClient.filterStatusOk(http);
  const configured = yield* Config.String('GLOUPS_CATALOG_DIR').pipe(Config.withDefault('.catalog'));
  const directory = path.resolve(configured);
  yield* fs.makeDirectory(directory, { recursive: true });
  const files = offlineFiles(country);
  // Beside the build it replaces, so that putting it in place is one move.
  const working = yield* fs.makeTempDirectoryScoped({ directory });

  // Before the products: without the verdicts, a catalogue would show every additive as unread.
  const additives = yield* source.get(ADDITIVES_URL).pipe(
    Effect.flatMap(HttpClientResponse.schemaBodyJson(AdditiveTaxonomy)),
    Effect.map(toAdditiveFacts),
  );
  if (additives.length === 0) return yield* BuildStopped.make({ message: 'The additives file is empty' });
  const response = yield* source.get(EXPORT_URL);
  const plain = path.join(working, 'catalogue.sqlite');
  const { products, skipped } = yield* build({
    target: plain,
    country,
    lines: response.stream.pipe(throughZlib(createGunzip), Stream.decodeText(), Stream.splitLines),
    additives,
  });

  const packed = path.join(working, files.catalogue);
  yield* fs.stream(plain).pipe(
    throughZlib(() => createGzip({ level: 9 })),
    Stream.run(fs.sink(packed)),
  );
  const sizeOf = (file: string) => Effect.map(fs.stat(file), ({ size }) => Number(size));
  const bytes = yield* sizeOf(packed);
  const plainBytes = yield* sizeOf(plain);
  const now = yield* DateTime.now;
  const manifest = yield* Schema.encodeEffect(ManifestFile)({
    version: DateTime.formatIso(now),
    products,
    bytes,
    plainBytes,
    country,
    delta: null,
  });
  yield* fs.rename(packed, path.join(directory, files.catalogue));
  yield* fs.writeFileString(path.join(directory, files.manifest), manifest);
  yield* Console.log(`${country}: ${products} products, ${skipped} left out, ${bytes} bytes in ${directory}`);
}, Effect.scoped);

const command = Command.make(
  'build-catalogue',
  {
    country: Flag.Literals('country', OfflineCountry.literals).pipe(
      Flag.withDefault('fr' as const),
      Flag.withDescription('Whose shelves'),
    ),
  },
  main,
).pipe(Command.withDescription('Builds the offline catalogue of one country.'));

if (import.meta.main) {
  Command.run(command, { version: '1.0.0' }).pipe(
    Effect.provide([BunServices.layer, FetchHttpClient.layer]),
    BunRuntime.runMain,
  );
}
