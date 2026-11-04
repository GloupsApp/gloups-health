/**
 * Loads the built French catalogue into Postgres, so a scan is answered from
 * here rather than from Open Food Facts, whose rate limiter turns perfectly
 * ordinary products into "not in the base".
 *
 *   bun run --filter @mioum/api catalog:import
 */
import { sql } from 'drizzle-orm';
import { catalogEntry } from '../src/db/schema';
import { Effect } from 'effect';
import { withDatabase, type Database } from '../src/db/database';
import { ConfigService } from '../src/config';
import { DatabaseSync } from 'node:sqlite';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import { resolve } from 'node:path';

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

async function main(db: Database): Promise<void> {
  const directory = resolve(process.env.MIOUM_CATALOG_DIR ?? '.catalog');
  const file = resolve(directory, 'catalog-fr.sqlite');

  // The catalogue is kept gzipped, since that is the form the phones download.
  // An unpacked copy left by a previous run is only trusted while it is newer
  // than the archive: a stale one would import last month's catalogue in
  // silence, which is worse than importing nothing.
  const packed = `${file}.gz`;
  if (!existsSync(packed)) throw new Error(`no catalogue at ${packed}`);
  const fresh = existsSync(file) && (await stat(file)).mtimeMs >= (await stat(packed)).mtimeMs;
  if (!fresh) {
    console.log('unpacking the catalogue');
    await pipeline(createReadStream(packed), createGunzip(), createWriteStream(file));
  }
  const database = new DatabaseSync(file, { readOnly: true });

  try {
    const { total } = database.prepare('select count(*) as total from products').get() as {
      total: number;
    };
    console.log(`${total} products in ${file}`);

    // Replaced wholesale: a product dropped from the export has been dropped
    // from the shelves too, and half an import is worse than none.
    const done = await Effect.runPromise(
      db.transaction((tx) =>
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
                rows.map((row) => ({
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
            if (written % 50_000 < BATCH) console.log(`${written} / ${total}`);
          }
          return written;
        }),
      ),
    );

    console.log(`done: ${done} products`);
  } finally {
    database.close();
  }
}

void withDatabase(new ConfigService().getOrThrow('DATABASE_URL'), main);
