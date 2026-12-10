import type { Kitchen } from '@gloups/contracts';
import { and, eq, gte } from 'drizzle-orm';
import { Effect, Layer } from 'effect';
import { Database } from '../../db/database';
import { activityDay, aiSpend, profile, subscription, user, weightEntry } from '../../db/schema';
import { lockWeightHistory } from '../../progress/infrastructure/weight-lock';
import type { UserId } from '../../shared/domain/user-id';
import { ProfileStore, type HealthConsent } from '../application/profile-store';
import type { toStored } from '../domain/profile';
import { readKitchen } from './kitchen-reader';

export const profileStoreLayer = Layer.effect(
  ProfileStore,
  Effect.gen(function* () {
    const db = yield* Database;

    const save = (userId: UserId, data: ReturnType<typeof toStored>, now: Date) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            yield* lockWeightHistory(tx, userId);
            const [before] = yield* tx
              .select({ weightKg: profile.weightKg })
              .from(profile)
              .where(eq(profile.userId, userId));
            yield* tx
              .insert(profile)
              .values({ userId, ...data })
              .onConflictDoUpdate({ target: profile.userId, set: data });

            if (before?.weightKg !== data.weightKg) {
              yield* tx
                .insert(weightEntry)
                .values({ userId, measuredAt: now, kg: data.weightKg, source: 'manual' })
                .onConflictDoUpdate({
                  target: [weightEntry.userId, weightEntry.measuredAt],
                  set: { kg: data.weightKg, source: 'manual' },
                });
            }

            const [account] = yield* tx
              .select({ budgetAdjustKcal: user.budgetAdjustKcal })
              .from(user)
              .where(eq(user.id, userId));
            return account?.budgetAdjustKcal ?? 0;
          }),
        )
        .pipe(Effect.orDie);

    const find = (userId: UserId) =>
      db
        .select({ stored: profile, budgetAdjustKcal: user.budgetAdjustKcal })
        .from(profile)
        .innerJoin(user, eq(user.id, profile.userId))
        .where(eq(profile.userId, userId))
        .pipe(
          Effect.map(([found]) =>
            found === undefined ? undefined : { ...found.stored, budgetAdjustKcal: found.budgetAdjustKcal },
          ),
          Effect.orDie,
        );

    const tier = (userId: UserId) =>
      db
        .select({ tier: user.tier, paidUntil: subscription.expiresAt })
        .from(user)
        .leftJoin(subscription, eq(subscription.userId, user.id))
        .where(eq(user.id, userId))
        .pipe(
          Effect.map(([account]) => account),
          Effect.orDie,
        );

    const saveKitchen = (userId: UserId, kitchen: Kitchen) =>
      db
        .update(user)
        .set(kitchen)
        .where(eq(user.id, userId))
        .returning({ id: user.id })
        .pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.orDie,
        );

    const healthConsent = (userId: UserId) =>
      db
        .select({ version: user.healthConsentVersion, givenAt: user.healthConsentAt })
        .from(user)
        .where(eq(user.id, userId))
        .pipe(
          Effect.map(([found]) =>
            found?.version != null && found.givenAt !== null
              ? { version: found.version, givenAt: found.givenAt }
              : null,
          ),
          Effect.orDie,
        );

    const saveHealthConsent = (userId: UserId, consent: HealthConsent) =>
      db
        .update(user)
        .set({ healthConsentVersion: consent.version, healthConsentAt: consent.givenAt })
        .where(eq(user.id, userId))
        .returning({ id: user.id })
        .pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.orDie,
        );

    const activitySince = (userId: UserId, since: Date) =>
      db
        .select({ date: activityDay.date, activeKcal: activityDay.activeKcal })
        .from(activityDay)
        .where(and(eq(activityDay.userId, userId), gte(activityDay.date, since)))
        .pipe(Effect.orDie);

    /** The store's record goes with the account, and what the house spent stays counted under no name. */
    const remove = (userId: UserId) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            yield* tx.delete(subscription).where(eq(subscription.userId, userId));
            yield* tx.update(aiSpend).set({ userId: null }).where(eq(aiSpend.userId, userId));
            yield* tx.delete(user).where(eq(user.id, userId));
          }),
        )
        .pipe(Effect.orDie);

    return ProfileStore.of({
      save,
      find,
      tier,
      /** A missing account stays a 401: the router reads it from the defect. */
      kitchen: (userId) => readKitchen(db, userId).pipe(Effect.orDie),
      saveKitchen,
      healthConsent,
      saveHealthConsent,
      activitySince,
      remove,
    });
  }),
);
