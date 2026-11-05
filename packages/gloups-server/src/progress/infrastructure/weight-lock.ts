import { eq } from 'drizzle-orm';
import { Effect } from 'effect';
import type { Database } from '../../db/database';
import { user } from '../../db/schema';
import { UnauthorizedException } from '../../http/errors';

/** Serializes weight edits, deletion tombstones, and the corresponding profile update. */
export function lockWeightHistory(db: Pick<Database, 'select'>, userId: string) {
  return Effect.gen(function* () {
    const [account] = yield* db.select({ id: user.id }).from(user).where(eq(user.id, userId)).for('no key update');
    if (!account) return yield* Effect.fail(new UnauthorizedException('user_no_longer_exists'));
  });
}
