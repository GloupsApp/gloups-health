import { beforeEach, describe, expect, it } from 'bun:test';
import { Effect, Layer, Schema } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import { AccountGone, HouseFull, QuotaExhausted } from '../domain/errors';
import type { QuotaAccount } from '../domain/quota';
import { Quota, type QuotaLimits } from './quota';
import { QuotaLedger } from './quota-ledger';

const user = UserId.make('user-1');
const now = new Date(Date.UTC(2026, 8, 9, 15));
const free: QuotaAccount = {
  tier: 'free',
  quotaDate: null,
  quotaUsed: 0,
  coachWeek: null,
  coachUsed: 0,
  paidUntil: null,
};

let account: QuotaAccount | undefined;
let houseUsed: number;
let houseLocks: number;
let recorded: number[];

const memory = Layer.succeed(
  QuotaLedger,
  QuotaLedger.of({
    read: () => Effect.sync(() => account),
    transact: (effect) => effect,
    lockHouse: Effect.sync(() => {
      houseLocks += 1;
    }),
    usedToday: () => Effect.sync(() => houseUsed),
    recordDaily: (_, __, used) =>
      Effect.sync(() => {
        recorded.push(used);
      }),
    recordWeekly: (_, __, used) =>
      Effect.sync(() => {
        recorded.push(used);
      }),
    releaseDaily: () => Effect.void,
    releaseWeekly: () => Effect.void,
  }),
);

const run = <A, E>(use: (quota: Quota['Service']) => Effect.Effect<A, E>, limits: Partial<QuotaLimits> = {}) =>
  Effect.runPromise(
    Effect.service(Quota).pipe(
      Effect.flatMap(use),
      Effect.provide(
        Quota.layer({ freeAnalysesPerDay: 2, freeCoachPerWeek: 2, dailyAnalysesMax: 0, ...limits }).pipe(
          Layer.provide(memory),
        ),
      ),
    ),
  );

function resetOf(error: unknown) {
  return Schema.is(QuotaExhausted)(error) ? error.resetsAt.toISOString() : null;
}

beforeEach(() => {
  account = free;
  houseUsed = 0;
  houseLocks = 0;
  recorded = [];
});

describe('Quota.consume', () => {
  it('reserves an attempt', async () => {
    const state = await run((quota) => quota.consume(user, now));

    expect(state).toEqual({ used: 1, limit: 2, remaining: 1 });
    expect(recorded).toEqual([1]);
  });

  it('refuses past the limit, until tomorrow', async () => {
    account = { ...free, quotaDate: new Date(Date.UTC(2026, 8, 9)), quotaUsed: 2 };
    const error = await run((quota) => Effect.flip(quota.consume(user, now)));

    expect(error.pipe(resetOf)).toBe('2026-09-10T00:00:00.000Z');
    expect(recorded).toEqual([]);
  });

  it('never counts someone who pays', async () => {
    account = { ...free, tier: 'paid' };
    const state = await run((quota) => quota.consume(user, now));

    expect(state.limit).toBeNull();
    expect(recorded).toEqual([]);
  });

  it('refuses everyone once the shared ceiling is reached, paying or not', async () => {
    account = { ...free, tier: 'paid' };
    houseUsed = 10;
    const error = await run((quota) => Effect.flip(quota.consume(user, now)), { dailyAnalysesMax: 10 });

    expect(error).toBeInstanceOf(HouseFull);
  });

  it('takes no shared lock without a ceiling', async () => {
    await run((quota) => quota.consume(user, now));

    expect(houseLocks).toBe(0);
  });

  it('refuses an account that is gone', async () => {
    account = undefined;

    expect(await run((quota) => Effect.flip(quota.consume(user, now)))).toBeInstanceOf(AccountGone);
  });
});

describe('Quota.consumeCoach', () => {
  it('refuses past the limit, until next Monday', async () => {
    account = { ...free, coachWeek: new Date(Date.UTC(2026, 8, 7)), coachUsed: 2 };
    const error = await run((quota) => Effect.flip(quota.consumeCoach(user, now)));

    expect(error.pipe(resetOf)).toBe('2026-09-14T00:00:00.000Z');
  });
});
