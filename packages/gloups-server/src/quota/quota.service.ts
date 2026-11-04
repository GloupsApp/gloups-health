import { Effect } from 'effect';
import { and, eq, gt, sql, sum } from 'drizzle-orm';
import * as tables from '../db/schema';
import { ForbiddenException, ServiceUnavailableException, UnauthorizedException } from '../http/errors';
import type { QuotaConfig } from '../config';
import type { Database } from '../db/database';

export class QuotaExhaustedException extends ForbiddenException {
  constructor(public readonly resetsAt: Date) {
    super({ code: 'quota_exhausted', resetsAt: resetsAt.toISOString() });
  }
}

/**
 * The whole household, or the whole test flight, in one day. Per-person quotas
 * cap what one person costs; this caps what the bill can be, whatever the
 * number of people holding a phone. Reported as a busy server rather than as a
 * spent quota, since nobody can buy their way past it.
 */
export class HouseFullException extends ServiceUnavailableException {
  constructor(resetsAt: Date) {
    super({ code: 'house_full', resetsAt: resetsAt.toISOString() });
  }
}

export interface QuotaState {
  used: number;
  /** null means unlimited: JSON has no Infinity, so say it in the type. */
  limit: number | null;
  remaining: number | null;
}

const UNLIMITED: QuotaState = { used: 0, limit: null, remaining: null };

const quotaColumns = {
  tier: tables.user.tier,
  quotaDate: tables.user.quotaDate,
  quotaUsed: tables.user.quotaUsed,
  coachWeek: tables.user.coachWeek,
  coachUsed: tables.user.coachUsed,
};

type QuotaAccount = Pick<typeof tables.user.$inferSelect, keyof typeof quotaColumns>;

export class QuotaService {
  constructor(
    private readonly db: Database,
    private readonly config: QuotaConfig,
  ) {}

  peek(userId: string, now: Date = new Date()) {
    return Effect.gen({ self: this }, function* () {
      const account = yield* readAccount(this.db, userId);
      return dailyState(account, now, this.config.freeAnalysesPerDay);
    });
  }

  /**
   * Reserved before the model is called and released when the call fails, so a
   * failed analysis never costs the user an attempt.
   */
  consume(userId: string, now: Date = new Date()) {
    return this.db.transaction((tx) =>
      Effect.gen({ self: this }, function* () {
        const ceiling = this.config.dailyAnalysesMax;
        const today = startOfDay(now);
        if (ceiling > 0) {
          // The shared ceiling needs its own lock across accounts.
          yield* tx.execute(sql`select pg_advisory_xact_lock(hashtext('mioum:analysis-quota'))`);
          const [row] = yield* tx
            .select({ used: sum(tables.user.quotaUsed) })
            .from(tables.user)
            .where(eq(tables.user.quotaDate, today));
          if (Number(row?.used ?? 0) >= ceiling) {
            return yield* Effect.fail(new HouseFullException(startOfNextDay(now)));
          }
        }

        const account = yield* readAccount(tx, userId, true);
        const state = dailyState(account, now, this.config.freeAnalysesPerDay);
        if (state.limit === null) return state;
        if (state.used >= state.limit) {
          return yield* Effect.fail(new QuotaExhaustedException(startOfNextDay(now)));
        }

        const used = state.used + 1;
        yield* tx
          .update(tables.user)
          .set({ quotaDate: today, quotaUsed: used })
          .where(eq(tables.user.id, userId));
        return metered(used, state.limit);
      }),
    );
  }

  peekCoach(userId: string, now: Date = new Date()) {
    return Effect.gen({ self: this }, function* () {
      const account = yield* readAccount(this.db, userId);
      return weeklyState(account, now, this.config.freeCoachPerWeek);
    });
  }

  consumeCoach(userId: string, now: Date = new Date()) {
    return this.db.transaction((tx) =>
      Effect.gen({ self: this }, function* () {
        const account = yield* readAccount(tx, userId, true);
        const state = weeklyState(account, now, this.config.freeCoachPerWeek);
        if (state.limit === null) return state;
        if (state.used >= state.limit) {
          return yield* Effect.fail(new QuotaExhaustedException(startOfNextWeek(now)));
        }

        const used = state.used + 1;
        yield* tx
          .update(tables.user)
          .set({ coachWeek: startOfWeek(now), coachUsed: used })
          .where(eq(tables.user.id, userId));
        return metered(used, state.limit);
      }),
    );
  }

  /** The weekly counterpart: a question the model never answered costs nothing. */
  releaseCoach(userId: string, now: Date = new Date()) {
    return Effect.asVoid(
      this.db
        .update(tables.user)
        .set({ coachUsed: sql`${tables.user.coachUsed} - 1` })
        .where(
          and(
            eq(tables.user.id, userId),
            eq(tables.user.coachWeek, startOfWeek(now)),
            gt(tables.user.coachUsed, 0),
          ),
        ),
    );
  }

  release(userId: string, now: Date = new Date()) {
    return Effect.asVoid(
      this.db
        .update(tables.user)
        .set({ quotaUsed: sql`${tables.user.quotaUsed} - 1` })
        .where(
          and(
            eq(tables.user.id, userId),
            eq(tables.user.quotaDate, startOfDay(now)),
            gt(tables.user.quotaUsed, 0),
          ),
        ),
    );
  }
}

function readAccount(db: Pick<Database, 'select'>, userId: string, lock = false) {
  return Effect.gen(function* () {
    const query = db.select(quotaColumns).from(tables.user).where(eq(tables.user.id, userId));
    const [account] = yield* lock ? query.for('no key update') : query;
    if (!account) return yield* Effect.fail(new UnauthorizedException('user_no_longer_exists'));
    return account;
  });
}

function dailyState(account: QuotaAccount, now: Date, limit: number): QuotaState {
  if (account.tier === 'PAID') return UNLIMITED;
  const used = sameDay(account.quotaDate, now) ? account.quotaUsed : 0;
  return metered(used, limit);
}

function weeklyState(account: QuotaAccount, now: Date, limit: number): QuotaState {
  if (account.tier === 'PAID') return UNLIMITED;
  const used = sameWeek(account.coachWeek, now) ? account.coachUsed : 0;
  return metered(used, limit);
}

function metered(used: number, limit: number): QuotaState {
  return { used, limit, remaining: Math.max(0, limit - used) };
}

/** The coach quota runs by week, so a heavy Sunday does not eat the month. */
function startOfWeek(date: Date): Date {
  const day = startOfDay(date);
  const weekday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - weekday * 24 * 60 * 60 * 1000);
}

function startOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function startOfNextDay(date: Date): Date {
  return new Date(startOfDay(date).getTime() + 24 * 60 * 60 * 1000);
}

function startOfNextWeek(date: Date): Date {
  return new Date(startOfWeek(date).getTime() + 7 * 24 * 60 * 60 * 1000);
}

function sameDay(stored: Date | null, now: Date): boolean {
  return stored !== null && stored.getTime() === startOfDay(now).getTime();
}

function sameWeek(stored: Date | null, now: Date): boolean {
  return stored !== null && stored.getTime() === startOfWeek(now).getTime();
}
