import { eq } from 'drizzle-orm';
import { Effect, Layer } from 'effect';
import { Database } from '../../db/database';
import { subscription, user } from '../../db/schema';
import { Subscriptions } from '../application/subscriptions';

export const subscriptionsLayer = Layer.effect(
  Subscriptions,
  Effect.gen(function* () {
    const db = yield* Database;

    const accountExists = (userId: string) =>
      db.query.user.findFirst({ where: { id: userId }, columns: { id: true } }).pipe(
        Effect.map((account) => account !== undefined),
        Effect.orDie,
      );

    const grant = (userId: string, productId: string, expiresAt: Date | null) => {
      const values = { provider: 'revenuecat', status: productId, expiresAt };
      return db
        .transaction((tx) =>
          Effect.gen(function* () {
            yield* tx.update(user).set({ tier: 'paid' }).where(eq(user.id, userId));
            yield* tx
              .insert(subscription)
              .values({ userId, ...values })
              .onConflictDoUpdate({ target: subscription.userId, set: values });
          }),
        )
        .pipe(Effect.orDie);
    };

    const revoke = (userId: string) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            yield* tx.update(user).set({ tier: 'free' }).where(eq(user.id, userId));
            yield* tx.update(subscription).set({ status: 'expired' }).where(eq(subscription.userId, userId));
          }),
        )
        .pipe(Effect.orDie);

    return Subscriptions.of({ accountExists, grant, revoke });
  }),
);
