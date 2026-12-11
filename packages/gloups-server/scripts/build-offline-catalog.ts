/**
 * Builds the offline catalogue of one country for the app to download.
 *
 * Streams the Open Food Facts CSV export, keeps the products sold in the
 * country and the dozen columns a fiche needs, and writes a SQLite file the
 * phone opens as is. Nothing is held in memory: the export is over a gigabyte.
 *
 *   bun run --filter @gloups/server catalog:build                  # France
 *   bun run --filter @gloups/server catalog:build -- --country us  # United States
 *
 * Each country writes its own catalog-<country>.* files, so two builds never
 * touch each other's. Product names stay as Open Food Facts has them.
 *
 * Requires SQLite with FTS5 support.
 */
import { createGunzip, createGzip } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { BunServices } from '@effect/platform-bun';
import {
  Array as Arr,
  Clock,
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
import { FetchHttpClient, HttpClient, type HttpClientResponse } from 'effect/http';
import type { OfflineCountry } from '../src/catalog/domain/offline-country';
import { taxonomySchema, toFacts } from '../src/catalog/infrastructure/additives';
import { countryArgument, offlineFiles, soldIn } from '../src/catalog/infrastructure/offline-files';
import { toJson } from '../src/shared/domain/json';
import { throughZlib } from './zlib-stream';

const EXPORT_URL = 'https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz';
/** The whole additive taxonomy, EFSA verdicts included, in one file. */
const ADDITIVES_URL = 'https://static.openfoodfacts.org/data/taxonomies/additives.json';

/** Columns read out of the 211 the export carries. */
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

/**
 * A rowid table with an explicit id: the search index points at rows by
 * integer, and an id that is the rowid survives the final vacuum.
 */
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
`;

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
/** The EFSA verdict per additive, read the way the API reads it. */
create table additives (
  code text primary key,
  name text not null,
  risk text not null,
  adi text,
  source_url text
);
`;

/** Why a build stopped, in the words the log has always used. */
class BuildStopped extends Schema.TaggedError<BuildStopped, { readonly brand: unique symbol }>()('BuildStopped', {
  message: Schema.String,
}) {}

const isOk = (response: HttpClientResponse.HttpClientResponse) => response.status >= 200 && response.status < 300;

/**
 * Fetched before the products: a catalogue without verdicts would show every
 * additive as unread, so the build stops rather than ship one.
 */
const additiveFacts = Effect.gen(function* () {
  const response = yield* HttpClient.get(ADDITIVES_URL);
  if (!isOk(response)) return yield* BuildStopped.make({ message: `additives_unavailable_${response.status}` });
  const body = yield* response.json;
  const taxonomy = yield* Schema.decodeUnknownEffect(taxonomySchema)(body);
  const facts = Arr.map(Rec.toEntries(taxonomy), ([tag, entry]) => toFacts(tag, entry));
  if (facts.length === 0) return yield* BuildStopped.make({ message: 'additives_empty' });
  return facts;
});

function number(value: string): number | null {
  if (value === '') return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Tags come prefixed by language; the app only ever shows the bare word. */
function tags(value: string, prefix: RegExp): string | null {
  const list = pipe(
    Str.split(value, ','),
    Arr.map((tag) => Str.replace(Str.trim(tag), prefix, '')),
    Arr.filter((tag) => tag.length > 0),
  );
  return list.length === 0 ? null : Arr.join(list, ',');
}

/** The export's lines, inflated as they arrive and never held whole. */
const exportLines = Effect.gen(function* () {
  const response = yield* HttpClient.get(EXPORT_URL);
  if (!isOk(response)) return yield* BuildStopped.make({ message: `export_unavailable_${response.status}` });
  return response.stream.pipe(
    throughZlib(createGunzip),
    Stream.decodeText(),
    Stream.splitLines,
  );
});

/** What a build reads: where to write, for which country, the export's lines and the additive verdicts. */
export interface BuildInput<E, R> {
  readonly target: string;
  readonly country: OfflineCountry;
  readonly lines: Stream.Stream<string, E, R>;
  readonly facts: readonly ReturnType<typeof toFacts>[];
}

export const build = Effect.fnUntraced(function* <E, R>({ target, country, lines, facts }: BuildInput<E, R>) {
  const database = new DatabaseSync(target);
  database.exec('pragma journal_mode = off');
  database.exec('pragma synchronous = off');
  database.exec(SCHEMA);

  const addFact = database.prepare(
    'insert or replace into additives (code, name, risk, adi, source_url) values (?, ?, ?, ?, ?)',
  );
  for (const fact of facts) addFact.run(fact.code, fact.name, fact.risk, fact.adi, fact.sourceUrl);

  const insert = database.prepare(
    `insert or replace into products
     (barcode, name, brand, kcal, protein, carb, fat, fiber, sugars, satfat, salt,
      grade, nova, additives, allergens, organic, serving, package, image, scans)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  let index: Record<string, number> | null = null;
  let products = 0;
  let skipped = 0;

  /** Reads one line of the export, and names the column the header lacks, if one does. */
  const readLine = (line: string): string | undefined => {
    const cells = Str.split(line, '\t');

    if (index === null) {
      index = Rec.fromEntries(Arr.map(cells, (name, position) => [name, position] as const));
      for (const column of COLUMNS) {
        if (index[column] === undefined) return column;
      }
      return undefined;
    }

    const header = index;
    const at = (column: (typeof COLUMNS)[number]) => cells[header[column]] ?? '';

    if (!soldIn(at('countries_tags'), country)) return undefined;

    const barcode = Str.trim(at('code'));
    const name = Str.trim(at('product_name'));
    const kcal = number(at('energy-kcal_100g'));
    const scans = number(at('unique_scans_n'));

    // A product without a name or without calories cannot fill a fiche.
    if (barcode === '' || name === '' || kcal === null) {
      skipped += 1;
      return undefined;
    }

    insert.run(
      barcode,
      Str.slice(name, 0, 80),
      Str.slice(Str.trim(Str.split(at('brands'), ',')[0]), 0, 40) || null,
      kcal,
      number(at('proteins_100g')),
      number(at('carbohydrates_100g')),
      number(at('fat_100g')),
      number(at('fiber_100g')),
      number(at('sugars_100g')),
      number(at('saturated-fat_100g')),
      number(at('salt_100g')),
      /^[a-e]$/.test(at('nutriscore_grade')) ? at('nutriscore_grade') : null,
      number(at('nova_group')),
      tags(at('additives_tags'), /^en:/),
      tags(at('allergens'), /^[a-z]{2}:/),
      Str.includes(at('labels_tags'), 'organic') ? 1 : 0,
      number(at('serving_quantity')),
      number(at('product_quantity')),
      Str.trim(at('image_small_url')) || null,
      // How many phones have scanned it: the shelf's own answer to which of
      // three identical fiches is the real one.
      scans === null ? null : Math.round(scans),
    );

    products += 1;
    // One transaction for four million rows would hold the whole write in memory.
    if (products % 50_000 === 0) {
      database.exec('commit');
      database.exec('begin');
      process.stdout.write(`\r${products.toLocaleString('fr-FR')} produits`);
    }
    return undefined;
  };

  database.exec('begin');
  yield* Stream.runForEachArray(lines, (chunk) =>
    Effect.suspend(() => {
      for (const line of chunk) {
        const missing = readLine(line);
        if (missing !== undefined) return Effect.fail(BuildStopped.make({ message: `missing_column_${missing}` }));
      }
      return Effect.void;
    }),
  );
  database.exec('commit');

  // Built in one pass once every row is in: cheaper than a trigger per insert.
  database.exec(SEARCH_INDEX);
  database.exec("insert into products_fts (products_fts) values ('optimize')");

  const builtNow = yield* DateTime.now;
  const builtAt = DateTime.formatIso(builtNow);
  database.prepare('insert into meta (key, value) values (?, ?)').run('country', country);
  database.prepare('insert into meta (key, value) values (?, ?)').run('builtAt', builtAt);
  database.prepare('insert into meta (key, value) values (?, ?)').run('products', String(products));
  database.exec('vacuum');
  database.close();

  return { products, skipped };
});

const main = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const country = countryArgument(process.argv.slice(2));
  const files = offlineFiles(country);
  const catalogDir = yield* Config.String('GLOUPS_CATALOG_DIR').pipe(Config.withDefault('.catalog'));
  const directory = path.resolve(catalogDir);
  yield* fs.makeDirectory(directory, { recursive: true });

  // One working file per country, so a build of one never clobbers the other's.
  const working = path.resolve(directory, `building-${country}.sqlite`);
  yield* fs.remove(working, { force: true });

  const started = yield* Clock.currentTimeMillis;
  const facts = yield* additiveFacts;
  const lines = yield* exportLines;
  const { products, skipped } = yield* build({ target: working, country, lines, facts });

  const plain = Number((yield* fs.stat(working)).size);
  const packed = path.resolve(directory, files.catalog);
  yield* fs.stream(working).pipe(
    throughZlib(() => createGzip({ level: 9 })),
    Stream.run(fs.sink(`${packed}.tmp`)),
  );
  // Swapped in one move so a download never catches a half-written file.
  yield* fs.rename(`${packed}.tmp`, packed);
  yield* fs.remove(working, { force: true });

  const size = Number((yield* fs.stat(packed)).size);
  const packedAt = yield* DateTime.now;
  const version = DateTime.formatIso(packedAt);
  const manifest = yield* toJson({
    version,
    products,
    bytes: size,
    // What lands on the phone once inflated: a download bar counts the bytes
    // written to disk, and the transport hides how many were sent.
    plainBytes: plain,
    delta: null,
    country,
  });
  yield* fs.writeFileString(path.resolve(directory, files.manifest), manifest);

  const finished = yield* Clock.currentTimeMillis;
  yield* Console.log(
    `\n${country} : ${products.toLocaleString('fr-FR')} produits, ${skipped.toLocaleString('fr-FR')} écartés, ` +
      `${(size / 1024 / 1024).toFixed(1)} Mo, ${Math.round((finished - started) / 1000)} s`,
  );
});

// Imported by a test or a one-off check, it builds nothing on its own.
if (import.meta.main) await main.pipe(Effect.provide([BunServices.layer, FetchHttpClient.layer]), Effect.runPromise);
