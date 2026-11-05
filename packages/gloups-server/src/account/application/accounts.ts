import { Context, type Effect } from 'effect';
import type { RecoveryCandidate } from '../domain/auth';

/** Where accounts and their refresh tokens are kept. Hashes only: never a token or a code. */
export class Accounts extends Context.Service<
  Accounts,
  {
    /** One transaction: a failure undoes all of it. */
    transact<A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, R>;
    /** The account of this installation, created on first sight. */
    forInstallation(installationId: string): Effect.Effect<string>;
    storeRefreshToken(userId: string, hash: string, expiresAt: Date): Effect.Effect<void>;
    /** Locks the account owning this token, so recovery cannot revoke it halfway through. */
    lockByRefreshToken(hash: string): Effect.Effect<string | undefined>;
    /** Answers whether a live, unexpired token was spent. */
    spendRefreshToken(hash: string, now: Date): Effect.Effect<boolean>;
    revokeRefreshTokens(userId: string, now: Date): Effect.Effect<void>;
    /** Replaces any earlier code, and answers whether the account exists. */
    setRecoveryCode(userId: string, hash: string, now: Date): Effect.Effect<boolean>;
    /** Locks the code's owner and this phone's account, in a stable order. */
    lockForRecovery(hash: string, installationId: string): Effect.Effect<RecoveryCandidate[]>;
    hasHistory(userId: string): Effect.Effect<boolean>;
    remove(userId: string): Effect.Effect<void>;
    /** Moves the account here and spends its code. */
    moveTo(userId: string, installationId: string): Effect.Effect<void>;
    exists(userId: string): Effect.Effect<boolean>;
  }
>()('gloups/account/Accounts') {}
