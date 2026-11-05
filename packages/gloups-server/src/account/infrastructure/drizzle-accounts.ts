import { and, eq, gte, isNull, or } from 'drizzle-orm';
import { Effect, Layer } from 'effect';
import { SqlError } from 'effect/sql';
import { Database } from '../../db/database';
import { requireRow } from '../../db/rows';
import { meal, refreshToken, user, weightEntry } from '../../db/schema';
import { Accounts } from '../application/accounts';

/** Queries join `transact` through the Effect context; see `plannedMealsLayer`. */
export const accountsLayer = Layer.effect(
  Accounts,
  Effect.gen(function* () {
    const db = yield* Database;

    const transact = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
      db.transaction(() => effect).pipe(Effect.catchIf(SqlError.isSqlError, Effect.die));

    const forInstallation = (installationId: string) =>
      db
        .insert(user)
        .values({ installationId })
        .onConflictDoUpdate({ target: user.installationId, set: { installationId } })
        .returning({ id: user.id })
        .pipe(
          Effect.map(([account]) => requireRow(account).id),
          Effect.orDie,
        );

    const storeRefreshToken = (userId: string, hash: string, expiresAt: Date) =>
      db
        .insert(refreshToken)
        .values({ userId, tokenHash: hash, expiresAt })
        .pipe(Effect.asVoid, Effect.orDie);

    const lockByRefreshToken = (hash: string) =>
      db
        .select({ id: user.id })
        .from(user)
        .innerJoin(refreshToken, eq(refreshToken.userId, user.id))
        .where(eq(refreshToken.tokenHash, hash))
        .for('update', { of: user })
        .pipe(
          Effect.map(([account]) => account?.id),
          Effect.orDie,
        );

    const spendRefreshToken = (hash: string, now: Date) =>
      db
        .update(refreshToken)
        .set({ revokedAt: now })
        .where(
          and(
            eq(refreshToken.tokenHash, hash),
            isNull(refreshToken.revokedAt),
            gte(refreshToken.expiresAt, now),
          ),
        )
        .returning({ id: refreshToken.id })
        .pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.orDie,
        );

    const revokeRefreshTokens = (userId: string, now: Date) =>
      db
        .update(refreshToken)
        .set({ revokedAt: now })
        .where(and(eq(refreshToken.userId, userId), isNull(refreshToken.revokedAt)))
        .pipe(Effect.asVoid, Effect.orDie);

    const setRecoveryCode = (userId: string, hash: string, now: Date) =>
      db
        .update(user)
        .set({ recoveryCodeHash: hash, recoveryCodeAt: now })
        .where(eq(user.id, userId))
        .returning({ id: user.id })
        .pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.orDie,
        );

    const lockForRecovery = (hash: string, installationId: string) =>
      db
        .select({
          id: user.id,
          installationId: user.installationId,
          recoveryCodeHash: user.recoveryCodeHash,
        })
        .from(user)
        .where(or(eq(user.recoveryCodeHash, hash), eq(user.installationId, installationId)))
        .orderBy(user.id)
        .for('update')
        .pipe(Effect.orDie);

    const hasHistory = (userId: string) =>
      Effect.all([
        db.select({ id: meal.id }).from(meal).where(eq(meal.userId, userId)).limit(1),
        db.select({ id: weightEntry.id }).from(weightEntry).where(eq(weightEntry.userId, userId)).limit(1),
      ]).pipe(
        Effect.map(([meals, weights]) => meals.length > 0 || weights.length > 0),
        Effect.orDie,
      );

    const remove = (userId: string) =>
      db.delete(user).where(eq(user.id, userId)).pipe(Effect.asVoid, Effect.orDie);

    const moveTo = (userId: string, installationId: string) =>
      db
        .update(user)
        .set({ installationId, recoveryCodeHash: null, recoveryCodeAt: null })
        .where(eq(user.id, userId))
        .pipe(Effect.asVoid, Effect.orDie);

    const exists = (userId: string) =>
      db
        .select({ id: user.id })
        .from(user)
        .where(eq(user.id, userId))
        .limit(1)
        .pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.orDie,
        );

    return Accounts.of({
      transact,
      forInstallation,
      storeRefreshToken,
      lockByRefreshToken,
      spendRefreshToken,
      revokeRefreshTokens,
      setRecoveryCode,
      lockForRecovery,
      hasHistory,
      remove,
      moveTo,
      exists,
    });
  }),
);
