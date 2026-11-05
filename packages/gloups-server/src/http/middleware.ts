import { Context, Effect, Layer, Option, Schema, type Scope } from 'effect';
import { HttpEffect, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { type HttpApiEndpoint, HttpApiMiddleware, HttpApiSchema, HttpApiSecurity } from 'effect/http-api';
import { EventProducerScope } from '../ai/sse';
import type { Authenticator } from '../account/http/auth.routes';
import { UserId } from '../shared/domain/user-id';
import { UnauthorizedException } from './errors';
import { type RateLimiter, type Throttle, clientIp } from './rate-limit';
import { failureResponse, parseBody } from './request';

/** Any failure a handler may raise. `Ingress` renders them, so this schema never encodes. */
export const HttpFailure = Schema.declare((value: unknown): value is Error => value instanceof Error);

/** What a refusal looks like to the app, for the API's documentation. */
const Refusal = Schema.Struct({
  statusCode: Schema.optionalKey(Schema.Finite),
  message: Schema.optionalKey(Schema.String),
  error: Schema.optionalKey(Schema.String),
  code: Schema.optionalKey(Schema.String),
});

function refusal(status: number) {
  return Refusal.pipe(HttpApiSchema.status(status));
}

export class CurrentUser extends Context.Service<CurrentUser, UserId>()('gloups/CurrentUser') {}

/** A route's own limits, where the defaults do not suit it. */
export class Throttled extends Context.Service<Throttled, Throttle>()('gloups/Throttled') {}

/**
 * Wraps every route. Bodies are read here, before the token, so a malformed
 * request fails the same way signed in or not, and every failure leaves here.
 */
export class Ingress extends HttpApiMiddleware.Service<Ingress, { provides: EventProducerScope }>()(
  'gloups/Ingress',
  { error: [HttpFailure, refusal(400), refusal(404), refusal(429)] },
) {}

/** Checks the token, then counts the request against the person. */
export class Authenticated extends HttpApiMiddleware.Service<Authenticated, { provides: CurrentUser }>()(
  'gloups/Authenticated',
  { error: [HttpFailure, refusal(401)], security: { bearer: HttpApiSecurity.bearer } },
) {}

/** Counts the request against its address. */
export class Public extends HttpApiMiddleware.Service<Public>()('gloups/Public') {}

/**
 * HttpApi would refuse a body that is not JSON with its own 415, and would read
 * one sent without a content type. The app expects both to count as missing, and
 * a compressed body has to reach the decoder inflated.
 */
function replay(request: HttpServerRequest.HttpServerRequest, text: string | undefined) {
  const { 'content-encoding': _encoding, 'content-length': _length, ...headers } = request.headers;
  return HttpServerRequest.fromWeb(
    new Request(new URL(request.url, 'http://localhost'), {
      method: request.method,
      headers: { ...headers, 'content-type': 'application/json' },
      body: text,
    }),
  ).modify({ peerAddress: request.peerAddress, remoteAddress: request.remoteAddress });
}

function count(limiter: RateLimiter | undefined, endpoint: HttpApiEndpoint.Top, userId?: UserId) {
  return Effect.gen(function* () {
    if (limiter === undefined) return;
    const request = yield* HttpServerRequest.HttpServerRequest;
    const headers: Record<string, string> = {};
    yield* HttpEffect.appendPreResponseHandler((_request, response) =>
      Effect.succeed(HttpServerResponse.setHeaders(response, headers)),
    );
    limiter.check(
      `${endpoint.method} ${endpoint.path}`,
      clientIp(
        Option.getOrElse(request.peerAddress, () => 'unknown'),
        request.headers['x-forwarded-for'],
      ),
      userId,
      headers,
      Context.getOrUndefined(endpoint.annotations, Throttled),
    );
  });
}

export function middlewareLayer(
  auth: Authenticator,
  producerScope: Scope.Scope,
  limiter: RateLimiter | undefined,
) {
  return Layer.mergeAll(
    Layer.succeed(Ingress)((handle, { endpoint }) =>
      Effect.gen(function* () {
        const request = yield* HttpServerRequest.HttpServerRequest;
        const { text } = yield* parseBody(request);
        if (endpoint.payload.size === 0) return yield* handle;
        return yield* handle.pipe(
          Effect.provideService(HttpServerRequest.HttpServerRequest, replay(request, text)),
        );
      }).pipe(
        Effect.provideService(EventProducerScope, producerScope),
        Effect.catchCause((cause) => failureResponse(cause, endpoint.method, endpoint.path)),
      ),
    ),
    Layer.succeed(Authenticated)({
      // The header is read here rather than taken as decoded: the scheme has to be
      // written exactly, and a missing token has its own answer.
      bearer: (handle, { endpoint }) =>
        Effect.gen(function* () {
          const { authorization } = (yield* HttpServerRequest.HttpServerRequest).headers;
          if (!authorization?.startsWith('Bearer ')) {
            return yield* Effect.fail(new UnauthorizedException('missing_access_token'));
          }
          const userId = yield* auth.verifyAccessToken(authorization.slice('Bearer '.length));
          if (!(yield* auth.userExists(userId))) {
            return yield* Effect.fail(new UnauthorizedException('user_no_longer_exists'));
          }
          yield* count(limiter, endpoint, UserId.make(userId));
          return yield* handle.pipe(Effect.provideService(CurrentUser, UserId.make(userId)));
        }),
    }),
    Layer.succeed(Public)((handle, { endpoint }) =>
      count(limiter, endpoint).pipe(Effect.andThen(handle)),
    ),
  );
}
