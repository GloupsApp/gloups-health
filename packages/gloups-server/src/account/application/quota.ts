import { Context, Effect, Layer } from 'effect';
import type { QuotaState } from '../../shared/domain/quota';
import type { UserId } from '../../shared/domain/user-id';
import { AccountGone, HouseFull, QuotaExhausted } from '../domain/errors';
import {
  dailyState,
  metered,
  startOfDay,
  startOfNextDay,
  startOfNextWeek,
  startOfWeek,
  weeklyState,
} from '../domain/quota';
import { QuotaLedger } from './quota-ledger';

export interface QuotaLimits {
  readonly freeAnalysesPerDay: number;
  readonly freeCoachPerWeek: number;
  /** Across every account, per day. Zero means no ceiling. */
  readonly dailyAnalysesMax: number;
}

export class Quota extends Context.Service<
  Quota,
  {
    peek(userId: UserId, now: Date): Effect.Effect<QuotaState, AccountGone>;
    /**
     * Reserved before the model is called and released when the call fails, so
     * a failed analysis never costs the user an attempt.
     */
    consume(userId: UserId, now: Date): Effect.Effect<QuotaState, AccountGone | HouseFull | QuotaExhausted>;
    release(userId: UserId, now: Date): Effect.Effect<void>;
    peekCoach(userId: UserId, now: Date): Effect.Effect<QuotaState, AccountGone>;
    consumeCoach(userId: UserId, now: Date): Effect.Effect<QuotaState, AccountGone | QuotaExhausted>;
    /** The weekly counterpart: a question the model never answered costs nothing. */
    releaseCoach(userId: UserId, now: Date): Effect.Effect<void>;
  }
>()('gloups/account/Quota') {
  static layer(limits: QuotaLimits) {
    return Layer.effect(
      Quota,
      Effect.gen(function* () {
        const ledger = yield* QuotaLedger;

        const account = Effect.fnUntraced(function* (userId: UserId, lock: boolean) {
          const found = yield* ledger.read(userId, lock);
          if (found === undefined) return yield* new AccountGone();
          return found;
        });

        const peek = Effect.fn('Quota.peek')(function* (userId: UserId, now: Date) {
          return dailyState(yield* account(userId, false), now, limits.freeAnalysesPerDay);
        });

        const consume = Effect.fn('Quota.consume')(function* (userId: UserId, now: Date) {
          return yield* ledger.transact(
            Effect.gen(function* () {
              const today = startOfDay(now);
              if (limits.dailyAnalysesMax > 0) {
                yield* ledger.lockHouse;
                const used = yield* ledger.usedToday(today);
                if (used >= limits.dailyAnalysesMax) {
                  return yield* new HouseFull({ resetsAt: startOfNextDay(now) });
                }
              }

              const state = dailyState(yield* account(userId, true), now, limits.freeAnalysesPerDay);
              if (state.limit === null) return state;
              if (state.used >= state.limit) {
                return yield* new QuotaExhausted({ resetsAt: startOfNextDay(now) });
              }

              const used = state.used + 1;
              yield* ledger.recordDaily(userId, today, used);
              return metered(used, state.limit);
            }),
          );
        });

        const release = Effect.fn('Quota.release')(function* (userId: UserId, now: Date) {
          yield* ledger.releaseDaily(userId, startOfDay(now));
        });

        const peekCoach = Effect.fn('Quota.peekCoach')(function* (userId: UserId, now: Date) {
          return weeklyState(yield* account(userId, false), now, limits.freeCoachPerWeek);
        });

        const consumeCoach = Effect.fn('Quota.consumeCoach')(function* (userId: UserId, now: Date) {
          return yield* ledger.transact(
            Effect.gen(function* () {
              const state = weeklyState(yield* account(userId, true), now, limits.freeCoachPerWeek);
              if (state.limit === null) return state;
              if (state.used >= state.limit) {
                return yield* new QuotaExhausted({ resetsAt: startOfNextWeek(now) });
              }

              const used = state.used + 1;
              yield* ledger.recordWeekly(userId, startOfWeek(now), used);
              return metered(used, state.limit);
            }),
          );
        });

        const releaseCoach = Effect.fn('Quota.releaseCoach')(function* (userId: UserId, now: Date) {
          yield* ledger.releaseWeekly(userId, startOfWeek(now));
        });

        return Quota.of({ peek, consume, release, peekCoach, consumeCoach, releaseCoach });
      }),
    );
  }
}
