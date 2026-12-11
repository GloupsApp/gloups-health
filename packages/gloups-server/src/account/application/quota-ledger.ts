import { Context, type Effect } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import type { QuotaAccount } from '../domain/quota';

/** Where what a person has used is counted. */
export class QuotaLedger extends Context.Service<
  QuotaLedger,
  {
    /** Answers undefined when the account is gone. Locks it inside `transact` when asked. */
    read(userId: UserId, lock?: boolean): Effect.Effect<QuotaAccount | undefined>;
    /** One transaction: a failure undoes all of it. */
    transact<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R>;
    /** Alone on the shared ceiling until the transaction ends. */
    readonly lockHouse: Effect.Effect<void>;
    usedToday(today: Date): Effect.Effect<number>;
    recordDaily(userId: UserId, today: Date, used: number): Effect.Effect<void>;
    recordWeekly(userId: UserId, week: Date, used: number): Effect.Effect<void>;
    releaseDaily(userId: UserId, today: Date): Effect.Effect<void>;
    releaseWeekly(userId: UserId, week: Date): Effect.Effect<void>;
  }
>()('@gloups/server/account/application/quota-ledger/QuotaLedger') {}
