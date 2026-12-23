/**
 * Puts a catalogue that `build.ts` made into the API's database, where it
 * answers searches, and scans the outside source cannot answer.
 *
 *   bun packages/gloups-server/scripts/catalogue/load.ts --database <id> --file .catalog/catalog-fr.sqlite.gz
 *
 * Reads CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN, whose token needs "D1 Write".
 *
 * Products are replaced where they stand, and those the file no longer has go
 * last, so a search always finds a whole catalogue and a load that stopped is
 * simply run again. Cloudflare makes the database wait during an import, so it
 * goes in small ones.
 */
import { DatabaseSync } from 'node:sqlite';
import { createGunzip } from 'node:zlib';
import { importD1Database } from '@alchemy.run/cloudflare/D1/ImportDatabase';
import { CredentialsFromEnv } from '@distilled.cloud/cloudflare/Credentials';
import { BunRuntime, BunServices } from '@effect/platform-bun';
import type { OfflineCountry } from '@gloups/domain/Catalogue.external';
import type { Entry } from '@gloups/domain/rules/grouping';
import { Array as Arr, Config, Console, Effect, FileSystem, Path, Schema, Stream } from 'effect';
import { Command, Flag } from 'effect/cli';
import { FetchHttpClient } from 'effect/http';
import { canonicalIds } from './group.ts';
import { throughZlib } from './zlib-stream.ts';

/** D1 takes no statement over 100,000 bytes. */
const STATEMENT_BYTES = 80_000;
/** About 5 MB, or 15,000 products: a few seconds of import. */
const STATEMENTS_AT_ONCE = 60;
const PAGE = 5000;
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

export class NothingToLoad extends Schema.TaggedError<NothingToLoad, { readonly brand: unique symbol }>()(
  'NothingToLoad',
  { message: Schema.String },
) {}

const bytesOf = (text: string) => new TextEncoder().encode(text).byteLength;

/** The file's products as SQL values, which SQLite itself quotes. */
function* valuesIn(database: DatabaseSync): Generator<string> {
  const page = database.prepare(
    `select id, '(' || ${Arr.join(Arr.map(COLUMNS, ([, from]) => `quote(${from})`), " || ',' || ")} || ')' as row
     from products where id > ? order by id limit ${PAGE}`,
  );
  let last = 0;
  while (true) {
    const rows = page.all(last) as { readonly id: number; readonly row: string }[];
    for (const { id, row } of rows) {
      yield row;
      last = id;
    }
    if (rows.length < PAGE) return;
  }
}

/** The SQL that makes the database hold this catalogue and nothing else, statement by statement. */
export function* loadStatements(database: DatabaseSync): Generator<string> {
  database.exec('create temp table grouped (barcode text primary key, canonical text not null) without rowid');
  const entries = database
    .prepare(
      `select barcode, name, brand, kcal, sugars, salt, grade, nova,
         serving as servingG, package as packageG, image as imageUrl, scans from products order by barcode`,
    )
    .all() as unknown as Entry[];
  const group = database.prepare('insert into grouped (barcode, canonical) values (?, ?)');
  database.exec('begin');
  for (const [barcode, canonical] of canonicalIds(entries)) group.run(barcode, canonical);
  database.exec('commit');

  let values: string[] = [];
  let size = 0;
  for (const value of valuesIn(database)) {
    const bytes = bytesOf(value);
    if (values.length > 0 && size + bytes > STATEMENT_BYTES) {
      yield INSERT + Arr.join(values, ',\n') + REPLACE;
      values = [];
      size = 0;
    }
    values.push(value);
    size += bytes;
  }
  if (values.length > 0) yield INSERT + Arr.join(values, ',\n') + REPLACE;

  const { build } = database.prepare("select quote(value) as build from meta where key = 'builtAt'").get() as {
    build: string;
  };
  yield `DELETE FROM entry WHERE build <> ${build};\n`;
}

const load = Effect.fn('load')(function* (options: { readonly database: string; readonly file: string }) {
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

  const imports = yield* Stream.fromIterable(loadStatements(database)).pipe(
    Stream.grouped(STATEMENTS_AT_ONCE),
    Stream.mapEffect((statements) =>
      importD1Database({ accountId, databaseId: options.database, sqlData: Arr.join(statements, '') }),
    ),
    Stream.zipWithIndex,
    Stream.tap(([, index]) => Console.log(`import ${index + 1} done`)),
    Stream.runCount,
  );
  yield* Console.log(`${products} products loaded in ${imports} imports`);
}, Effect.scoped);

export const loadCommand = Command.make(
  'load-catalogue',
  {
    database: Flag.String('database').pipe(Flag.withDescription("The library's database, by its id at Cloudflare")),
    file: Flag.File('file', { mustExist: true }).pipe(Flag.withDescription('A catalogue that build.ts made')),
  },
  load,
).pipe(Command.withDescription('Replaces the national catalogue in the database with the one in a file.'));

if (import.meta.main) {
  Command.run(loadCommand, { version: '1.0.0' }).pipe(
    Effect.provide([CredentialsFromEnv, FetchHttpClient.layer, BunServices.layer]),
    BunRuntime.runMain,
  );
}
