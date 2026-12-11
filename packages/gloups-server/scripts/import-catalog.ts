/**
 * Loads the built French catalogue into Postgres, so a scan is answered from
 * here rather than from Open Food Facts, whose rate limiter turns perfectly
 * ordinary products into "not in the base".
 *
 *   bun run --filter @gloups/server catalog:import
 */
import { sql } from 'drizzle-orm';
import { catalogEntry } from '../src/db/schema';
import { BunServices } from '@effect/platform-bun';
import { Array as Arr, Config, Console, Effect, FileSystem, Option, Path, Schema, Stream } from 'effect';
import { Database } from '../src/db/database';
import { DatabaseSync } from 'node:sqlite';
import { createGunzip } from 'node:zlib';
import { scriptDatabaseLayer } from './script-database';
import { throughZlib } from './zlib-stream';

const BATCH = 2500;

interface Row {
  barcode: string;
  name: string;
  brand: string | null;
  kcal: number;
  protein: number | null;
  carb: number | null;
  fat: number | null;
  fiber: number | null;
  sugars: number | null;
  satfat: number | null;
  salt: number | null;
  grade: string | null;
  nova: number | null;
  additives: string | null;
  allergens: string | null;
  organic: number;
  serving: number | null;
  package: number | null;
  image: string | null;
  scans: number | null;
}

class CatalogMissing extends Schema.TaggedError<CatalogMissing, { readonly brand: unique symbol }>()(
  'CatalogMissing',
  { message: Schema.String },
) {}

const main = Effect.gen(function* () {
  const db = yield* Database;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const catalogDir = yield* Config.String('GLOUPS_CATALOG_DIR').pipe(Config.withDefault('.catalog'));
  const directory = path.resolve(catalogDir);
  const file = path.resolve(directory, 'catalog-fr.sqlite');
  const modified = (target: string) =>
    fs.stat(target).pipe(
      Effect.map((info) =>
        info.mtime.pipe(
          Option.map((at) => at.getTime()),
          Option.getOrElse(() => 0),
        ),
      ),
    );

  // The catalogue is kept gzipped, since that is the form the phones download.
  // An unpacked copy left by a previous run is only trusted while it is newer
  // than the archive: a stale one would import last month's catalogue in
  // silence, which is worse than importing nothing.
  const packed = `${file}.gz`;
  if (!(yield* fs.exists(packed))) return yield* CatalogMissing.make({ message: `no catalogue at ${packed}` });
  const fresh = (yield* fs.exists(file)) && (yield* modified(file)) >= (yield* modified(packed));
  if (!fresh) {
    yield* Console.log('unpacking the catalogue');
    yield* fs.stream(packed).pipe(throughZlib(createGunzip), Stream.run(fs.sink(file)));
  }

  const importFrom = Effect.fnUntraced(function* (database: DatabaseSync) {
    const { total } = database.prepare('select count(*) as total from products').get() as {
      total: number;
    };
    yield* Console.log(`${total} products in ${file}`);

    // Replaced wholesale: a product dropped from the export has been dropped
    // from the shelves too, and half an import is worse than none.
    const done = yield* db.transaction((tx) =>
      Effect.gen(function* () {
        yield* tx.execute(sql`truncate table ${catalogEntry}`);

        const read = database.prepare('select * from products limit ? offset ?');
        let written = 0;

        while (written < total) {
          const rows = read.all(BATCH, written) as unknown as Row[];
          if (rows.length === 0) break;

          yield* tx
            .insert(catalogEntry)
            .values(
              Arr.map(rows, (row) => ({
                barcode: row.barcode,
                name: row.name,
                brand: row.brand,
                kcal: row.kcal,
                protein: row.protein,
                carb: row.carb,
                fat: row.fat,
                fiber: row.fiber,
                sugars: row.sugars,
                satFat: row.satfat,
                salt: row.salt,
                grade: row.grade,
                nova: row.nova,
                additives: row.additives,
                allergens: row.allergens,
                organic: row.organic === 1,
                servingG: row.serving,
                packageG: row.package,
                imageUrl: row.image,
                scans: row.scans,
              })),
            )
            .onConflictDoNothing();

          written += rows.length;
          if (written % 50_000 < BATCH) yield* Console.log(`${written} / ${total}`);
        }
        return written;
      }),
    );

    yield* Console.log(`done: ${done} products`);
  });

  yield* Effect.acquireUseRelease(
    Effect.sync(() => new DatabaseSync(file, { readOnly: true })),
    importFrom,
    (database) => Effect.sync(() => database.close()),
  );
});

await main.pipe(Effect.provide([scriptDatabaseLayer, BunServices.layer]), Effect.runPromise);
