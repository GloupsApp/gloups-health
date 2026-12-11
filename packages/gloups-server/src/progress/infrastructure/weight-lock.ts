import { eq } from 'drizzle-orm';
import { Effect } from 'effect';
import { dual } from 'effect/Function';
import type { Database } from '../../db/database';
import { user } from '../../db/schema';
import { AccountGone } from '../../shared/domain/refusals';

type Db = Pick<Database['Service'], 'select'>;

const lock = (db: Db, userId: string) =>
  Effect.gen(function* () {
    const [account] = yield* db.select({ id: user.id }).from(user).where(eq(user.id, userId)).for('no key update');
    if (account === undefined) return yield* AccountGone.make({});
  });

/** Serializes weight edits, deletion tombstones, and the corresponding profile update. */
export const lockWeightHistory: {
  (userId: string): (db: Db) => ReturnType<typeof lock>;
  (db: Db, userId: string): ReturnType<typeof lock>;
} = dual(2, lock);
