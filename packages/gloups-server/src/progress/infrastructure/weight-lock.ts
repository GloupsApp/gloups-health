import { eq } from 'drizzle-orm';
import { Effect } from 'effect';
import type { Database } from '../../db/database';
import { user } from '../../db/schema';
import { AccountGone } from '../../shared/domain/refusals';

/** Serializes weight edits, deletion tombstones, and the corresponding profile update. */
export function lockWeightHistory(db: Pick<Database['Service'], 'select'>, userId: string) {
  return Effect.gen(function* () {
    const [account] = yield* db.select({ id: user.id }).from(user).where(eq(user.id, userId)).for('no key update');
    if (!account) return yield* new AccountGone();
  });
}
