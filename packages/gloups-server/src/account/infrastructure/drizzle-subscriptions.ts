import { eq, sql } from 'drizzle-orm';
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

    /** Writes the event unless a later one is already kept, and moves the tier only when it did. */
    const settle = (
      userId: string,
      tier: 'paid' | 'free',
      inserted: { status: string; expiresAt: Date | null },
      changed: { status: string; expiresAt?: Date | null },
      eventAt: Date,
    ) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            const written = yield* tx
              .insert(subscription)
              .values({ userId, provider: 'revenuecat', ...inserted, lastEventAt: eventAt })
              .onConflictDoUpdate({
                target: subscription.userId,
                set: { provider: 'revenuecat', ...changed, lastEventAt: eventAt },
                setWhere: sql`${subscription.lastEventAt} is null or ${subscription.lastEventAt} <= ${eventAt}`,
              })
              .returning({ userId: subscription.userId });
            if (written.length === 0) return false;
            yield* tx.update(user).set({ tier }).where(eq(user.id, userId));
            return true;
          }),
        )
        .pipe(Effect.orDie);

    const grant = (userId: string, productId: string, expiresAt: Date | null, eventAt: Date) => {
      const values = { status: productId, expiresAt };
      return settle(userId, 'paid', values, values, eventAt);
    };

    const revoke = (userId: string, eventAt: Date) =>
      settle(userId, 'free', { status: 'expired', expiresAt: null }, { status: 'expired' }, eventAt);

    return Subscriptions.of({ accountExists, grant, revoke });
  }),
);
