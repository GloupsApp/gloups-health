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
import { createInterface } from 'node:readline';
import { createWriteStream } from 'node:fs';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { createReadStream } from 'node:fs';
import { createGunzip, createGzip } from 'node:zlib';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { Schema } from 'effect';
import type { OfflineCountry } from '../src/catalog/domain/offline-country';
import { taxonomySchema, toFacts } from '../src/catalog/infrastructure/additives';
import { countryArgument, offlineFiles, soldIn } from '../src/catalog/infrastructure/offline-files';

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

/**
 * Fetched before the products: a catalogue without verdicts would show every
 * additive as unread, so the build stops rather than ship one.
 */
async function additiveFacts() {
  const response = await fetch(ADDITIVES_URL);
  if (!response.ok) throw new Error(`additives_unavailable_${response.status}`);
  const taxonomy = Schema.decodeUnknownSync(taxonomySchema)(await response.json());
  const facts = Object.entries(taxonomy).map(([tag, entry]) => toFacts(tag, entry));
  if (facts.length === 0) throw new Error('additives_empty');
  return facts;
}

function number(value: string): number | null {
  if (value === '') return null;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Tags come prefixed by language; the app only ever shows the bare word. */
function tags(value: string, prefix: RegExp): string | null {
  const list = value
    .split(',')
    .map((tag) => tag.trim().replace(prefix, ''))
    .filter((tag) => tag.length > 0);
  return list.length === 0 ? null : list.join(',');
}

/** The export's lines, inflated as they arrive and never held whole. */
async function exportLines(): Promise<AsyncIterable<string>> {
  const response = await fetch(EXPORT_URL);
  if (!response.ok || response.body === null) {
    throw new Error(`export_unavailable_${response.status}`);
  }

  const reader = response.body.getReader();
  return createInterface({
    input: Readable.from(
      (async function* () {
        try {
          for (;;) {
            const chunk = await reader.read();
            if (chunk.done) break;
            yield chunk.value;
          }
        } finally {
          await reader.cancel();
          reader.releaseLock();
        }
      })(),
    ).pipe(createGunzip()),
    crlfDelay: Infinity,
  });
}

export async function build(
  target: string,
  country: OfflineCountry,
  lines: AsyncIterable<string>,
  facts: readonly ReturnType<typeof toFacts>[],
): Promise<{ products: number; skipped: number }> {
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

  database.exec('begin');
  for await (const line of lines) {
    const cells = line.split('\t');

    if (index === null) {
      index = Object.fromEntries(cells.map((name, position) => [name, position]));
      for (const column of COLUMNS) {
        if (index[column] === undefined) throw new Error(`missing_column_${column}`);
      }
      continue;
    }

    const at = (column: (typeof COLUMNS)[number]) => cells[index![column]] ?? '';

    if (!soldIn(at('countries_tags'), country)) continue;

    const barcode = at('code').trim();
    const name = at('product_name').trim();
    const kcal = number(at('energy-kcal_100g'));
    const scans = number(at('unique_scans_n'));

    // A product without a name or without calories cannot fill a fiche.
    if (barcode === '' || name === '' || kcal === null) {
      skipped += 1;
      continue;
    }

    insert.run(
      barcode,
      name.slice(0, 80),
      at('brands').split(',')[0]?.trim().slice(0, 40) || null,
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
      at('labels_tags').includes('organic') ? 1 : 0,
      number(at('serving_quantity')),
      number(at('product_quantity')),
      at('image_small_url').trim() || null,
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
  }
  database.exec('commit');

  // Built in one pass once every row is in: cheaper than a trigger per insert.
  database.exec(SEARCH_INDEX);
  database.exec("insert into products_fts (products_fts) values ('optimize')");

  database.prepare('insert into meta (key, value) values (?, ?)').run('country', country);
  database
    .prepare('insert into meta (key, value) values (?, ?)')
    .run('builtAt', new Date().toISOString());
  database.prepare('insert into meta (key, value) values (?, ?)').run('products', String(products));
  database.exec('vacuum');
  database.close();

  return { products, skipped };
}

async function main(): Promise<void> {
  const country = countryArgument(process.argv.slice(2));
  const files = offlineFiles(country);
  const directory = resolve(process.env.GLOUPS_CATALOG_DIR ?? '.catalog');
  await mkdir(directory, { recursive: true });

  // One working file per country, so a build of one never clobbers the other's.
  const working = resolve(directory, `building-${country}.sqlite`);
  await rm(working, { force: true });

  const started = Date.now();
  const facts = await additiveFacts();
  const { products, skipped } = await build(working, country, await exportLines(), facts);

  const { size: plain } = await stat(working);
  const packed = resolve(directory, files.catalog);
  await pipeline(
    createReadStream(working),
    createGzip({ level: 9 }),
    createWriteStream(`${packed}.tmp`),
  );
  // Swapped in one move so a download never catches a half-written file.
  await rename(`${packed}.tmp`, packed);
  await rm(working, { force: true });

  const { size } = await stat(packed);
  await writeFile(
    resolve(directory, files.manifest),
    JSON.stringify({
      version: new Date().toISOString(),
      products,
      bytes: size,
      // What lands on the phone once inflated: a download bar counts the bytes
      // written to disk, and the transport hides how many were sent.
      plainBytes: plain,
      delta: null,
      country,
    }),
  );

  console.log(
    `\n${country} : ${products.toLocaleString('fr-FR')} produits, ${skipped.toLocaleString('fr-FR')} écartés, ` +
      `${(size / 1024 / 1024).toFixed(1)} Mo, ${Math.round((Date.now() - started) / 1000)} s`,
  );
}

// Imported by a test or a one-off check, it builds nothing on its own.
if (import.meta.main) void main();
