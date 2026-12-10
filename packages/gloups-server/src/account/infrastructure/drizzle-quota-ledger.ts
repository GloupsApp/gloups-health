import { and, eq, gt, sql, sum } from 'drizzle-orm';
import { Effect, Layer } from 'effect';
import { SqlError } from 'effect/sql';
import { Database } from '../../db/database';
import * as tables from '../../db/schema';
import type { UserId } from '../../shared/domain/user-id';
import { QuotaLedger } from '../application/quota-ledger';

const quotaColumns = {
  tier: tables.user.tier,
  quotaDate: tables.user.quotaDate,
  quotaUsed: tables.user.quotaUsed,
  coachWeek: tables.user.coachWeek,
  coachUsed: tables.user.coachUsed,
  paidUntil: tables.subscription.expiresAt,
};

/** Queries join `transact` through the Effect context; see `plannedMealsLayer`. */
export const quotaLedgerLayer = Layer.effect(
  QuotaLedger,
  Effect.gen(function* () {
    const db = yield* Database;

    const read = (userId: UserId, lock = false) => {
      const query = db
        .select(quotaColumns)
        .from(tables.user)
        .leftJoin(tables.subscription, eq(tables.subscription.userId, tables.user.id))
        .where(eq(tables.user.id, userId));
      return (lock ? query.for('no key update', { of: tables.user }) : query).pipe(
        Effect.map(([account]) => account),
        Effect.orDie,
      );
    };

    const transact = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      db.transaction(() => effect).pipe(Effect.catchIf(SqlError.isSqlError, Effect.die));

    const lockHouse = db
      .execute(sql`select pg_advisory_xact_lock(hashtext('gloups:analysis-quota'))`)
      .pipe(Effect.asVoid, Effect.orDie);

    const usedToday = (today: Date) =>
      db
        .select({ used: sum(tables.user.quotaUsed) })
        .from(tables.user)
        .where(eq(tables.user.quotaDate, today))
        .pipe(
          Effect.map(([row]) => Number(row?.used ?? 0)),
          Effect.orDie,
        );

    const recordDaily = (userId: UserId, today: Date, used: number) =>
      db
        .update(tables.user)
        .set({ quotaDate: today, quotaUsed: used })
        .where(eq(tables.user.id, userId))
        .pipe(Effect.asVoid, Effect.orDie);

    const recordWeekly = (userId: UserId, week: Date, used: number) =>
      db
        .update(tables.user)
        .set({ coachWeek: week, coachUsed: used })
        .where(eq(tables.user.id, userId))
        .pipe(Effect.asVoid, Effect.orDie);

    const releaseDaily = (userId: UserId, today: Date) =>
      db
        .update(tables.user)
        .set({ quotaUsed: sql`${tables.user.quotaUsed} - 1` })
        .where(
          and(
            eq(tables.user.id, userId),
            eq(tables.user.quotaDate, today),
            gt(tables.user.quotaUsed, 0),
          ),
        )
        .pipe(Effect.asVoid, Effect.orDie);

    const releaseWeekly = (userId: UserId, week: Date) =>
      db
        .update(tables.user)
        .set({ coachUsed: sql`${tables.user.coachUsed} - 1` })
        .where(
          and(
            eq(tables.user.id, userId),
            eq(tables.user.coachWeek, week),
            gt(tables.user.coachUsed, 0),
          ),
        )
        .pipe(Effect.asVoid, Effect.orDie);

    return QuotaLedger.of({
      read,
      transact,
      lockHouse,
      usedToday,
      recordDaily,
      recordWeekly,
      releaseDaily,
      releaseWeekly,
    });
  }),
);
