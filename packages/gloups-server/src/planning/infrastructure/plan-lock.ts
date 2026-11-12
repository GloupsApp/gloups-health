import { sql } from 'drizzle-orm';
import type { Database } from '../../db/database';

/** Take this transaction lock before changing a user's plan, batch, or linked shopping lines. */
export function lockPlannedMeals(tx: Pick<Database['Service'], 'execute'>, userId: string) {
  return tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`gloups:planned:${userId}`}, 0))`);
}
