import { Schema } from 'effect';
import { HttpApiEndpoint, HttpApiGroup, HttpApiMiddleware } from 'effect/http-api';
import { UnauthorizedBody } from '../../http/errors';
import { Public } from '../../http/middleware';

/**
 * Checked before the body is decoded: a stranger learns nothing from its shape.
 * Declared on the endpoint, so it runs inside `Public` and outside the decoding.
 */
export class SignedWebhook extends HttpApiMiddleware.Service<SignedWebhook>()('gloups/SignedWebhook', {
  error: UnauthorizedBody,
}) {}

/** The slice of the RevenueCat webhook that decides whether someone is paying. */
const Event = Schema.Struct({
  event: Schema.Struct({
    type: Schema.String,
    app_user_id: Schema.NonEmptyString,
    product_id: Schema.optionalKey(Schema.String),
    expiration_at_ms: Schema.optionalKey(Schema.Finite.pipe(Schema.NullOr)),
    event_timestamp_ms: Schema.optionalKey(Schema.Finite),
  }),
});

export const billingApi = HttpApiGroup.make('billing')
  .add(HttpApiEndpoint.post('webhook', '/billing/webhook', { success: Schema.Struct({ handled: Schema.Boolean }), payload: Event }).middleware(SignedWebhook))
  .middleware(Public);
