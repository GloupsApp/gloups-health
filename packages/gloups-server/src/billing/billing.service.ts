import { timingSafeEqual } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { Effect, Redacted } from 'effect';
import { z } from 'zod';
import type { BillingConfig } from '../config';
import type { Database } from '../db/database';
import { subscription, user } from '../db/schema';
import { BadRequestException, UnauthorizedException } from '../http/errors';

/** The slice of the RevenueCat webhook that decides whether someone is paying. */
const eventSchema = z.object({
  event: z.object({
    type: z.string(),
    app_user_id: z.string().min(1),
    product_id: z.string().optional(),
    expiration_at_ms: z.number().optional().nullable(),
  }),
});

const ENTITLING = new Set([
  'INITIAL_PURCHASE',
  'RENEWAL',
  'UNCANCELLATION',
  'PRODUCT_CHANGE',
  'SUBSCRIPTION_EXTENDED',
]);

const REVOKING = new Set(['EXPIRATION', 'REFUND', 'SUBSCRIPTION_PAUSED']);

export class BillingService {
  constructor(
    private readonly db: Database,
    private readonly config: BillingConfig,
  ) {}

  webhook(authorization: string | undefined, body: unknown) {
    return Effect.gen({ self: this }, function* () {
      yield* this.assertAuthentic(authorization);

      const parsed = eventSchema.safeParse(body);
      if (!parsed.success) return yield* Effect.fail(new BadRequestException('invalid_body'));

      const {
        type,
        app_user_id: userId,
        product_id: productId,
        expiration_at_ms: expiresAtMs,
      } = parsed.data.event;

      const account = yield* this.db.query.user.findFirst({
        where: { id: userId },
        columns: { id: true },
      });
      // An event for someone we do not know is not an error on their side.
      if (!account) return { handled: false };

      if (ENTITLING.has(type)) {
        yield* this.grant(userId, productId ?? 'unknown', expiresAtMs ?? null);
        return { handled: true };
      }

      if (REVOKING.has(type)) {
        yield* this.revoke(userId);
        return { handled: true };
      }

      return { handled: false };
    });
  }

  private assertAuthentic(authorization: string | undefined) {
    return Effect.gen({ self: this }, function* () {
      const expected = Redacted.value(this.config.webhookSecret);

      if (expected === '') {
        // An unsigned webhook that grants paid tiers is an open door, so it is
        // only tolerated outside production.
        if (this.config.environment === 'production') {
          return yield* Effect.fail(new UnauthorizedException('webhook_secret_not_configured'));
        }
        return;
      }

      const given = authorization ?? '';
      const a = Buffer.from(given);
      const b = Buffer.from(expected);
      if (a.length !== b.length || !timingSafeEqual(a, b)) {
        return yield* Effect.fail(new UnauthorizedException('invalid_signature'));
      }
    });
  }

  private grant(userId: string, productId: string, expiresAtMs: number | null) {
    return Effect.gen({ self: this }, function* () {
      const expiresAt = expiresAtMs === null ? null : new Date(expiresAtMs);

      const values = { provider: 'revenuecat', status: productId, expiresAt };
      yield* this.db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.update(user).set({ tier: 'PAID' }).where(eq(user.id, userId));
          yield* tx
            .insert(subscription)
            .values({ userId, ...values })
            .onConflictDoUpdate({
              target: subscription.userId,
              set: values,
            });
        }),
      );
    });
  }

  private revoke(userId: string) {
    return this.db.transaction((tx) =>
      Effect.gen(function* () {
        yield* tx.update(user).set({ tier: 'FREE' }).where(eq(user.id, userId));
        yield* tx.update(subscription).set({ status: 'expired' }).where(eq(subscription.userId, userId));
      }),
    );
  }
}
