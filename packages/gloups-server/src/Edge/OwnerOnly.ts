import { Effect, Layer, Option, Redacted, Schema } from 'effect';
import { Mac } from 'effect/crypto';
import { HttpServerRequest } from 'effect/http';
import { HttpApiMiddleware } from 'effect/http-api';

/** The request does not carry the owner's secret. */
export class OwnerRefused extends Schema.TaggedError<OwnerRefused, { readonly brand: unique symbol }>()(
  'OwnerRefused',
  {},
  { httpApiStatus: 401 },
) {}

/** For the scripts the owner runs. It goes before the body is read. */
export class OwnerOnly extends HttpApiMiddleware.Service<OwnerOnly>()('gloups/OwnerOnly', { error: OwnerRefused }) {}

const utf8 = new TextEncoder();

/** Whether this request carries the secret as its bearer. Nobody does while there is none. */
export const isOwner = (secret: Option.Option<Redacted.Redacted>) =>
  Effect.map(HttpServerRequest.HttpServerRequest, ({ headers }) => {
    const sent = utf8.encode(headers.authorization ?? '');
    return Option.exists(secret, (kept) => Mac.timingSafeEqual(sent, utf8.encode(`Bearer ${Redacted.value(kept)}`)));
  });

export const ownerOnly = (secret: Option.Option<Redacted.Redacted>) =>
  Layer.succeed(
    OwnerOnly,
    Effect.fn('OwnerOnly')(function* (effect) {
      const owner = yield* isOwner(secret);
      return yield* owner ? effect : OwnerRefused.make({});
    }),
  );
