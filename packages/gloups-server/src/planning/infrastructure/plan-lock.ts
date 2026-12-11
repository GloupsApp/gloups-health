import { sql } from 'drizzle-orm';
import { dual } from 'effect/Function';
import type { Database } from '../../db/database';

type Tx = Pick<Database['Service'], 'execute'>;

const lock = (tx: Tx, userId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`gloups:planned:${userId}`}, 0))`);

/** Take this transaction lock before changing a user's plan, batch, or linked shopping lines. */
export const lockPlannedMeals: {
  (userId: string): (tx: Tx) => ReturnType<typeof lock>;
  (tx: Tx, userId: string): ReturnType<typeof lock>;
} = dual(2, lock);
