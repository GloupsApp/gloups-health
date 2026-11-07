/**
 * Builds the offline French catalogue the app downloads.
 *
 * Streams the Open Food Facts CSV export, keeps the French products and the
 * dozen columns a fiche needs, and writes a SQLite file the phone opens as is.
 * Nothing is held in memory: the export is over a gigabyte.
 *
 *   bun run --filter @gloups/api catalog:build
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
import { taxonomySchema, toFacts } from '../src/catalog/infrastructure/additives';

const EXPORT_URL = 'https://static.openfoodfacts.org/data/en.openfoodfacts.org.products.csv.gz';
const COUNTRY = 'en:france';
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

async function build(target: string): Promise<{ products: number; skipped: number }> {
  const database = new DatabaseSync(target);
  database.exec('pragma journal_mode = off');
  database.exec('pragma synchronous = off');
  database.exec(SCHEMA);

  const facts = await additiveFacts();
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

  const response = await fetch(EXPORT_URL);
  if (!response.ok || response.body === null) {
    throw new Error(`export_unavailable_${response.status}`);
  }

  const reader = response.body.getReader();
  const lines = createInterface({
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

    if (!at('countries_tags').includes(COUNTRY)) continue;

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

  database.prepare('insert into meta (key, value) values (?, ?)').run('country', 'fr');
  database
    .prepare('insert into meta (key, value) values (?, ?)')
    .run('builtAt', new Date().toISOString());
  database.prepare('insert into meta (key, value) values (?, ?)').run('products', String(products));
  database.exec('vacuum');
  database.close();

  return { products, skipped };
}

async function main(): Promise<void> {
  const directory = resolve(process.env.GLOUPS_CATALOG_DIR ?? '.catalog');
  await mkdir(directory, { recursive: true });

  const working = resolve(directory, 'building.sqlite');
  await rm(working, { force: true });

  const started = Date.now();
  const { products, skipped } = await build(working);

  const { size: plain } = await stat(working);
  const packed = resolve(directory, 'catalog-fr.sqlite.gz');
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
    resolve(directory, 'catalog-fr.json'),
    JSON.stringify({
      version: new Date().toISOString(),
      products,
      bytes: size,
      // What lands on the phone once inflated: a download bar counts the bytes
      // written to disk, and the transport hides how many were sent.
      plainBytes: plain,
      delta: null,
      country: 'fr',
    }),
  );

  console.log(
    `\n${products.toLocaleString('fr-FR')} produits, ${skipped.toLocaleString('fr-FR')} écartés, ` +
      `${(size / 1024 / 1024).toFixed(1)} Mo, ${Math.round((Date.now() - started) / 1000)} s`,
  );
}

void main();
