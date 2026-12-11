import { Effect, Layer, Redacted } from 'effect';
import { Mac } from 'effect/crypto';
import { HttpServerRequest } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import type { BillingConfig } from '../../config';
import { GloupsApi } from '../../http/api';
import { Unauthorized } from '../../http/errors';
import { Billing } from '../application/billing';
import { SignedWebhook } from './billing.api';

const utf8 = new TextEncoder();

function assertAuthentic(config: BillingConfig, authorization: string | undefined) {
  return Effect.gen(function* () {
    const expected = Redacted.value(config.webhookSecret);

    if (expected === '') {
      // An unsigned webhook that grants paid tiers is an open door, so it is
      // only tolerated outside production.
      if (config.environment === 'production') {
        return yield* Unauthorized.make({ message: 'webhook_secret_not_configured' });
      }
      return;
    }

    if (!Mac.timingSafeEqual(utf8.encode(authorization ?? ''), utf8.encode(expected))) {
      return yield* Unauthorized.make({ message: 'invalid_signature' });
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

export const billingRoutes = HttpApiBuilder.group(
  GloupsApi,
  'billing',
  Effect.fnUntraced(function* (handlers) {
    const billing = yield* Billing;

    return handlers.handle('webhook', ({ payload }) => {
      const { type, app_user_id, product_id, expiration_at_ms, event_timestamp_ms } = payload.event;
      return billing.handle({
        type,
        userId: app_user_id,
        productId: product_id,
        expiresAtMs: expiration_at_ms,
        eventAtMs: event_timestamp_ms,
      });
    });
  }),
);
