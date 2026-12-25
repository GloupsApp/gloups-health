/**
 * Puts a catalogue that `build.ts` made into the API's database, where it
 * answers searches, and scans the outside source cannot answer.
 *
 *   bun packages/gloups-server/scripts/catalogue/load.ts --database <id> --file .catalog/catalog-fr.sqlite.gz
 *
 * Reads CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN, whose token needs "D1 Write".
 *
 * The free plan writes 100,000 rows a day in all the databases of the account,
 * indexes included, and past them D1 answers nobody until midnight UTC. A whole
 * catalogue is far more. So a load stops once it wrote `--rows`, and the next one
 * goes on from there: it writes only what is not in the database as the file has
 * it. The products people scan most go first, and those the file no longer has
 * leave last, so a search always finds the best of it.
 */
import { DatabaseSync } from 'node:sqlite';
import { createGunzip } from 'node:zlib';
import { CredentialsFromEnv } from '@distilled.cloud/cloudflare/Credentials';
import { queryDatabase } from '@distilled.cloud/cloudflare/d1';
import { BunRuntime, BunServices } from '@effect/platform-bun';
import type { OfflineCountry } from '@gloups/domain/Catalogue.external';
import type { Entry } from '@gloups/domain/rules/grouping';
import { Array as Arr, Config, Console, Effect, Equal, FileSystem, Path, Schema, SchemaGetter, Stream } from 'effect';
import { Command, Flag } from 'effect/cli';
import { FetchHttpClient } from 'effect/http';
import { canonicalIds } from './group.ts';
import { throughZlib } from './zlib-stream.ts';

/** D1 takes no statement over 100,000 bytes. */
const STATEMENT_BYTES = 80_000;
const PAGE = 5000;
/** Half of what the free plan writes in a day: people sign in with the rest. */
const ROWS_A_DAY = 50_000;
/** The one country the database holds. Phones download the others. */
const NATIONAL: OfflineCountry = 'fr';

/** The columns of `entry`, each with where the file has it. */
const COLUMNS = [
  ['barcode', 'barcode'],
  ['name', 'name'],
  ['brand', 'brand'],
  ['kcal', 'kcal'],
  ['protein', 'protein'],
  ['carb', 'carb'],
  ['fat', 'fat'],
  ['fiber', 'fiber'],
  ['sugars', 'sugars'],
  ['"satFat"', 'satfat'],
  ['salt', 'salt'],
  ['grade', 'grade'],
  ['nova', 'nova'],
  ['additives', 'additives'],
  ['allergens', 'allergens'],
  ['organic', 'organic'],
  ['"servingG"', 'serving'],
  ['"packageG"', 'package'],
  ['"imageUrl"', 'image'],
  ['scans', 'scans'],
  ['"canonicalId"', '(select canonical from grouped where grouped.barcode = products.barcode)'],
  ['build', "(select value from meta where key = 'builtAt')"],
] as const;

const INSERT = `INSERT INTO entry (${Arr.join(Arr.map(COLUMNS, ([column]) => column), ', ')}) VALUES\n`;
const REPLACE = `\nON CONFLICT (barcode) DO UPDATE SET ${Arr.join(
  Arr.map(COLUMNS.slice(1), ([column]) => `${column} = excluded.${column}`),
  ', ',
)};\n`;

class NothingToLoad extends Schema.TaggedError<NothingToLoad, { readonly brand: unique symbol }>()(
  'NothingToLoad',
  { message: Schema.String },
) {}

const bytesOf = (text: string) => new TextEncoder().encode(text).byteLength;

interface Product {
  readonly barcode: string;
  /** As SQL values, which SQLite itself quotes. */
  readonly row: string;
  /** Its columns but for the build, to compare with what the database has. */
  readonly held: string;
}

const CONTENT = Arr.filter(COLUMNS, ([column]) => column !== 'build');
const heldAs = (columns: readonly string[]) => `json_array(${Arr.join(columns, ', ')})`;
/** One figure as both sides write it: Bun's SQLite keeps 15 digits of it in JSON, and Cloudflare's 17. */
const Figure = Schema.Finite.pipe(
  Schema.decode({
    decode: SchemaGetter.transform((figure) => Number(figure.toPrecision(15))),
    encode: SchemaGetter.passthrough(),
  }),
);
/** What one product holds, to compare. */
const Held = Schema.Union([Figure, Schema.String, Schema.Null]).pipe(Schema.Array, Schema.fromJsonString);
const readProducts = Schema.decodeUnknownEffect(
  Schema.Array(Schema.Struct({ barcode: Schema.String, row: Schema.String, held: Held })),
);
const readHeld = Schema.decodeUnknownEffect(
  Schema.Array(Schema.Struct({ id: Schema.Int, barcode: Schema.String, held: Held })),
);

/** Names each group of duplicates after one of its products, for the pages to read. */
function group(database: DatabaseSync) {
  database.exec('create temp table grouped (barcode text primary key, canonical text not null) without rowid');
  const entries = database
    .prepare(
      `select barcode, name, brand, kcal, sugars, salt, grade, nova,
         serving as servingG, package as packageG, image as imageUrl, scans from products order by barcode`,
    )
    .all() as unknown as Entry[];
  const insert = database.prepare('insert into grouped (barcode, canonical) values (?, ?)');
  database.exec('begin');
  for (const [barcode, canonical] of canonicalIds(entries)) insert.run(barcode, canonical);
  database.exec('commit');
}

/** The file's products, the most scanned first. */
export function* productsIn(database: DatabaseSync): Generator<Product> {
  group(database);
  database.exec(
    'create temp table ranked as select id as product from products order by scans is null, scans desc, id',
  );
  const page = database.prepare(
    `select ranked.rowid as place, barcode,
       '(' || ${Arr.join(Arr.map(COLUMNS, ([, from]) => `quote(${from})`), " || ',' || ")} || ')' as row,
       ${heldAs(Arr.map(CONTENT, ([, from]) => from))} as held
     from ranked join products on products.id = product where ranked.rowid > ? order by ranked.rowid limit ${PAGE}`,
  );
  let last = 0;
  while (true) {
    const rows = page.all(last) as unknown as (Product & { readonly place: number })[];
    yield* rows;
    const end = rows.at(-1);
    if (end === undefined) return;
    last = end.place;
  }
}

/** The statements that write these products, none longer than Cloudflare takes. */
export function* insertsOf(products: Iterable<Pick<Product, 'row'>>): Generator<string> {
  let values: string[] = [];
  let size = 0;
  for (const { row } of products) {
    const bytes = bytesOf(row);
    if (values.length > 0 && size + bytes > STATEMENT_BYTES) {
      yield INSERT + Arr.join(values, ',\n') + REPLACE;
      values = [];
      size = 0;
    }
    values.push(row);
    size += bytes;
  }
  if (values.length > 0) yield INSERT + Arr.join(values, ',\n') + REPLACE;
}

/** The statements that remove these. */
export const removalsOf = (barcodes: readonly string[]) =>
  Arr.map(
    Arr.chunksOf(barcodes, 1000),
    (some) => `DELETE FROM entry WHERE barcode IN (${Arr.join(Arr.map(some, (one) => `'${one}'`), ', ')});`,
  );

/** The library's database, and what this load wrote in it. */
const libraryAt = (target: { readonly accountId: string; readonly databaseId: string }) => {
  const ask = (sql: string) =>
    Effect.map(queryDatabase({ ...target, sql }), ({ result }) => ({
      rows: result[0]?.results ?? [],
      written: result[0]?.meta?.rowsWritten ?? 0,
    }));

  /** Every product it has, by its barcode. */
  const held = Effect.gen(function* () {
    const known = new Map<string, readonly unknown[]>();
    let last = 0;
    while (true) {
      const { rows } = yield* ask(
        `SELECT id, barcode, ${heldAs(Arr.map(CONTENT, ([column]) => column))} AS held
         FROM entry WHERE id > ${last} ORDER BY id LIMIT ${PAGE}`,
      );
      const page = yield* readHeld(rows);
      for (const one of page) known.set(one.barcode, one.held);
      const end = page.at(-1);
      if (end === undefined) return known;
      last = end.id;
    }
  });

  return { held, write: (sql: string) => Effect.map(ask(sql), ({ written }) => written) };
};

const load = Effect.fn('load')(function* (options: {
  readonly database: string;
  readonly file: string;
  readonly rows: number;
}) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const accountId = yield* Config.NonEmptyString('CLOUDFLARE_ACCOUNT_ID');
  const working = yield* fs.makeTempDirectoryScoped();
  const plain = path.join(working, 'catalogue.sqlite');
  yield* fs.stream(options.file).pipe(throughZlib(createGunzip), Stream.run(fs.sink(plain)));
  const database = yield* Effect.acquireRelease(
    Effect.sync(() => new DatabaseSync(plain)),
    (open) => Effect.sync(() => open.close()),
  );
  const { products, country } = database
    .prepare("select count(*) as products, (select value from meta where key = 'country') as country from products")
    .get() as { readonly products: number; readonly country: string };
  // Loading either would end by removing every product people search today.
  if (products === 0 || country !== NATIONAL) {
    return yield* NothingToLoad.make({ message: `${options.file} holds ${products} products of "${country}"` });
  }

  const library = libraryAt({ accountId, databaseId: options.database });
  const held = yield* library.held;
  const file = yield* readProducts(Array.from(productsIn(database)));
  const changed = Arr.filter(file, (product) => !Equal.equals(held.get(product.barcode), product.held));
  const kept = new Set(Arr.map(file, ({ barcode }) => barcode));
  const gone = Arr.filter(Array.from(held.keys()), (barcode) => !kept.has(barcode));
  yield* Console.log(`${products} products in the file: ${changed.length} to write, ${gone.length} to remove`);

  let written = 0;
  for (const sql of [...insertsOf(changed), ...removalsOf(gone)]) {
    if (written >= options.rows) {
      return yield* Console.log(
        `${written} rows written, which is enough for today. Run it again after midnight UTC: it goes on from here.`,
      );
    }
    written += yield* library.write(sql);
    yield* Console.log(`${written} rows written`);
  }
  yield* Console.log(`${products} products loaded: the database has the whole file`);
}, Effect.scoped);

export const loadCommand = Command.make(
  'load-catalogue',
  {
    database: Flag.String('database').pipe(Flag.withDescription("The library's database, by its id at Cloudflare")),
    file: Flag.File('file', { mustExist: true }).pipe(Flag.withDescription('A catalogue that build.ts made')),
    rows: Flag.Int('rows').pipe(
      Flag.withDefault(ROWS_A_DAY),
      Flag.withDescription('How many rows to write before it stops, indexes included'),
    ),
  },
  load,
).pipe(Command.withDescription('Brings the national catalogue in the database to the one in a file, a day at a time.'));

if (import.meta.main) {
  Command.run(loadCommand, { version: '1.0.0' }).pipe(
    Effect.provide([CredentialsFromEnv, FetchHttpClient.layer, BunServices.layer]),
    BunRuntime.runMain,
  );
}
