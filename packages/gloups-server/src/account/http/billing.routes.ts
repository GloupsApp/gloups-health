import { timingSafeEqual } from 'node:crypto';
import { Effect, Layer, Redacted } from 'effect';
import { HttpServerRequest } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import type { BillingConfig } from '../../config';
import { GloupsApi } from '../../http/api';
import { UnauthorizedException } from '../../http/errors';
import { ok } from '../../http/request';
import type { Billing } from '../application/billing';
import { SignedWebhook } from './billing.api';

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

export function signedWebhookLayer(config: BillingConfig) {
  return Layer.succeed(SignedWebhook)((handle) =>
    HttpServerRequest.HttpServerRequest.use((request) =>
      assertAuthentic(config, request.headers.authorization).pipe(Effect.andThen(handle)),
    ),
  );
}

export function billingRoutes(billing: Billing['Service']) {
  return HttpApiBuilder.group(GloupsApi, 'billing', (handlers) =>
    handlers.handle('webhook', ({ payload }) => {
      const { type, app_user_id, product_id, expiration_at_ms } = payload.event;
      return billing
        .handle({ type, userId: app_user_id, productId: product_id, expiresAtMs: expiration_at_ms })
        .pipe(ok);
    }),
  );
}
