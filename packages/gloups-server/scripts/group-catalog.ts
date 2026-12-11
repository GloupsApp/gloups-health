/**
 * Writes which fiche stands for which product, once a night.
 *
 * Open Food Facts has no notion of a product, only of a barcode, so the same
 * drink sits in the table three or four times. Grouping them while someone
 * waits for a search can only ever look at the handful of rows that search
 * returned; done here, it sees the whole catalogue and the search just reads
 * the answer.
 *
 *   bun run --filter @gloups/server catalog:group
 */
import { inArray } from 'drizzle-orm';
import { catalogEntry } from '../src/db/schema';
import { Array as Arr, Clock, Console, Effect, pipe, String as Str } from 'effect';
import { Database } from '../src/db/database';
import { resolveGroups, type Entry } from '../src/catalog/domain/grouping';
import { scriptDatabaseLayer } from './script-database';

/** Rows are compared inside a brand, and only there. */
const PAGE = 20_000;
/** A block this large is a brand name so vague it says nothing. */
const CROWD = 600;

function brandKey(brand: string | null): string {
  return pipe(
    brand ?? '',
    Str.normalize('NFD'),
    Str.replace(/[̀-ͯ]/g, ''),
    Str.toLowerCase,
    Str.replace(/[^a-z0-9]/g, ''),
  );
}

const main = Effect.gen(function* () {
  const db = yield* Database;
  const started = yield* Clock.currentTimeMillis;

  const blocks = new Map<string, Entry[]>();
  let cursor: string | undefined;
  let read = 0;

  // Read once, in barcode order, and keep only what the comparison needs.
  for (;;) {
    const rows = yield* db.query.catalogEntry.findMany({
      limit: PAGE,
      where: cursor === undefined ? undefined : { barcode: { gt: cursor } },
      orderBy: { barcode: 'asc' },
      columns: {
        barcode: true,
        name: true,
        brand: true,
        kcal: true,
        sugars: true,
        salt: true,
        grade: true,
        nova: true,
        servingG: true,
        packageG: true,
        imageUrl: true,
        scans: true,
      },
    });
    if (rows.length === 0) break;

    for (const row of rows) {
      const key = brandKey(row.brand);
      const block = blocks.get(key) ?? [];
      block.push(row);
      blocks.set(key, block);
    }

    read += rows.length;
    cursor = rows[rows.length - 1]!.barcode;
    if (read % 100_000 < PAGE) yield* Console.log(`${read} lues`);
  }

  let groups = 0;
  let merged = 0;
  let writes: { barcode: string; canonicalId: string }[] = [];

  const flush = Effect.gen(function* () {
    // One statement per canonical fiche: the members of a group share a value.
    const byCanonical = new Map<string, string[]>();
    for (const write of writes) {
      const kept = byCanonical.get(write.canonicalId) ?? [];
      kept.push(write.barcode);
      byCanonical.set(write.canonicalId, kept);
    }
    for (const [canonicalId, barcodes] of byCanonical) {
      yield* db.update(catalogEntry).set({ canonicalId }).where(inArray(catalogEntry.barcode, barcodes));
    }
    writes = [];
  });

  for (const [key, block] of blocks) {
    // An empty brand is not a brand: those rows stand for themselves.
    const parts = key === '' || block.length > CROWD ? Arr.map(block, (row) => [row]) : [block];

    for (const part of parts) {
      for (const { kept, members } of resolveGroups(part)) {
        groups += 1;
        if (members.length > 1) merged += members.length - 1;
        for (const row of members) writes.push({ barcode: row.barcode, canonicalId: kept.barcode });
      }
    }
    if (writes.length > 5_000) yield* flush;
  }
  yield* flush;

  const finished = yield* Clock.currentTimeMillis;
  yield* Console.log(
    `${read.toLocaleString('fr-FR')} fiches, ${groups.toLocaleString('fr-FR')} produits, ` +
      `${merged.toLocaleString('fr-FR')} doublons repliés, ${Math.round((finished - started) / 1000)} s`,
  );
});

await main.pipe(Effect.provide(scriptDatabaseLayer), Effect.runPromise);
