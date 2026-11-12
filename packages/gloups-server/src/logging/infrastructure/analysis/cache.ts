import { Effect } from 'effect';
import { eq, sql } from 'drizzle-orm';
import * as tables from '../../../db/schema';
import { requireRow } from '../../../db/rows';
import { estimationSchema, type Estimation, safeParse } from '@gloups/contracts';
import type { Database } from '../../../db/database';

/**
 * A hit is only a hit if it still parses: a row written before the estimation
 * schema gained a field is stale, and re-asking the model costs less than
 * serving a meal with a macro missing.
 */
export const readCachedEstimation = Effect.fn('readCachedEstimation')(function* (
  db: Database['Service'],
  hash: string,
) {
  const row = yield* db.query.analysisCache.findFirst({ where: { hash } });
  if (row === undefined) return null;

  const parsed = safeParse(estimationSchema, row.result);
  if (!parsed.success) return null;

  yield* Effect.map(
    db
      .update(tables.analysisCache)
      .set({ hits: sql`${tables.analysisCache.hits} + ${1}` })
      .where(eq(tables.analysisCache.hash, hash))
      .returning(),
    (rows) => requireRow(rows[0]),
  );
  // The model that answered travels with the result: a replay is the same
  // estimate, made by the same model, and the fiche should say so.
  return { estimation: parsed.data, model: row.model };
});

/**
 * Upsert rather than insert: a row the reader refused as stale is still a row,
 * and the answer that replaces it has to be allowed to land on top of it.
 */
export const writeCachedEstimation = Effect.fn('writeCachedEstimation')(function* (
  db: Database['Service'],
  hash: string,
  estimation: Estimation,
  model: string,
) {
  yield* Effect.map(
    db
      .insert(tables.analysisCache)
      .values({ hash, result: estimation, model })
      .onConflictDoUpdate({
        target: tables.analysisCache.hash,
        set: { result: estimation, model, hits: 0 },
      })
      .returning(),
    (rows) => requireRow(rows[0]),
  );
});
