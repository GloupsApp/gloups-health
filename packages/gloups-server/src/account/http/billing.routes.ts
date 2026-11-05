import { timingSafeEqual } from 'node:crypto';
import { Effect, Redacted } from 'effect';
import { z } from 'zod';
import type { BillingConfig } from '../../config';
import { BadRequestException, UnauthorizedException } from '../../http/errors';
import type { RouteRegistrar } from '../../http/router';
import type { Billing } from '../application/billing';

/** The slice of the RevenueCat webhook that decides whether someone is paying. */
const eventSchema = z.object({
  event: z.object({
    type: z.string(),
    app_user_id: z.string().min(1),
    product_id: z.string().optional(),
    expiration_at_ms: z.number().optional().nullable(),
  }),
});

function assertAuthentic(config: BillingConfig, authorization: string | undefined) {
  return Effect.gen(function* () {
    const expected = Redacted.value(config.webhookSecret);

    if (expected === '') {
      // An unsigned webhook that grants paid tiers is an open door, so it is
      // only tolerated outside production.
      if (config.environment === 'production') {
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

export function registerBillingRoutes(
  routes: RouteRegistrar,
  billing: Billing['Service'],
  config: BillingConfig,
): void {
  routes.public(
    'POST',
    '/billing/webhook',
    ({ headers, body }) =>
      Effect.gen(function* () {
        // Checked before the body is read: a stranger learns nothing from its shape.
        yield* assertAuthentic(config, headers.authorization);

        const parsed = eventSchema.safeParse(body);
        if (!parsed.success) return yield* Effect.fail(new BadRequestException('invalid_body'));

        const { type, app_user_id, product_id, expiration_at_ms } = parsed.data.event;
        return yield* billing.handle({
          type,
          userId: app_user_id,
          productId: product_id,
          expiresAtMs: expiration_at_ms,
        });
      }),
    { body: true, status: 200 },
  );
}
