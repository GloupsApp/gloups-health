import { Clock, Context, Effect, Layer, Option, String as Str } from 'effect';
import { dual } from 'effect/Function';
import { HttpEffect, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { type HttpApiEndpoint, HttpApiMiddleware, HttpApiSecurity } from 'effect/http-api';
import { EventProducerScope } from '../ai/sse';
import { Auth } from '../account/application/auth';
import { authenticator } from '../account/http/authenticator';
import { recordRequest } from '../observability/operations';
import { parseAcceptLanguage, RequestLanguage } from '../shared/domain/language';
import { UserId } from '../shared/domain/user-id';
import {
  BadRequestBody,
  PayloadTooLargeBody,
  TooManyRequests,
  TooManyRequestsBody,
  Unauthorized,
  UnauthorizedBody,
  UnsupportedEncodingBody,
} from './errors';
import { RateLimiter, type Throttle, clientIp } from './rate-limit';
import { parseBody, settleFailure } from './request';

export class CurrentUser extends Context.Service<CurrentUser, UserId>()(
  '@gloups/server/http/middleware/CurrentUser',
) {}

/** A route's own limits, where the defaults do not suit it. */
export class Throttled extends Context.Service<Throttled, Throttle>()(
  '@gloups/server/http/middleware/Throttled',
) {}

/**
 * Wraps every route. Bodies are read here, before the token, so a malformed
 * request fails the same way signed in or not, and every failure leaves here.
 * The language the person reads is read here too, from Accept-Language.
 */
export class Ingress extends HttpApiMiddleware.Service<
  Ingress,
  { provides: EventProducerScope | RequestLanguage }
>()(
  'gloups/Ingress',
  { error: [BadRequestBody, PayloadTooLargeBody, UnsupportedEncodingBody] },
) {}

/** Checks the token, then counts the request against the person. */
export class Authenticated extends HttpApiMiddleware.Service<Authenticated, { provides: CurrentUser }>()(
  'gloups/Authenticated',
  { error: [UnauthorizedBody, TooManyRequestsBody], security: { bearer: HttpApiSecurity.bearer } },
) {}

/**
 * Checks the app's token, or the web's session cookie when the web itself
 * asks: a browser elsewhere carries no Origin of ours, so it can never spend
 * the cookie here. For the few routes the web's pages call.
 */
export class SignedIn extends HttpApiMiddleware.Service<SignedIn, { provides: CurrentUser }>()('gloups/SignedIn', {
  error: [UnauthorizedBody, TooManyRequestsBody],
}) {}

/** What the web's pages may send with their cookie, and read back. */
export function webCorsHeaders(webOrigin: string) {
  return {
    'access-control-allow-origin': webOrigin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET, DELETE, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

/** Counts the request against its address. */
export class Public extends HttpApiMiddleware.Service<Public>()('gloups/Public', {
  error: TooManyRequestsBody,
}) {}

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

type Throttling = Effect.Effect<void, TooManyRequests, HttpServerRequest.HttpServerRequest>;

/** Counts the request against its route's limits, by address or by person. */
export const throttle: {
  (limiter: RateLimiter | undefined, route: string, limits: Throttle | undefined, userId?: UserId): Throttling;
  (route: string, limits: Throttle | undefined, userId?: UserId): (limiter: RateLimiter | undefined) => Throttling;
} = dual(
  // The pipeable form starts with the route; the direct one with the limiter, or none.
  (args) => typeof args[0] !== 'string',
  (limiter: RateLimiter | undefined, route: string, limits: Throttle | undefined, userId?: UserId): Throttling =>
    Effect.gen(function* () {
      if (limiter === undefined) return;
      const request = yield* HttpServerRequest.HttpServerRequest;
      const headers: Record<string, string> = {};
      yield* HttpEffect.appendPreResponseHandler((_request, response) =>
        Effect.succeed(response.pipe(HttpServerResponse.setHeaders(headers))),
      );
      const now = yield* Clock.currentTimeMillis;
      const peer = Option.getOrElse(request.peerAddress, () => request.headers['cf-connecting-ip'] ?? 'unknown');
      const allowed = yield* limiter.checkAsync(
        now,
        route,
        clientIp(peer, request.headers['x-forwarded-for']),
        userId,
        headers,
        limits,
      );
      if (!allowed) {
        return yield* TooManyRequests.make({ message: 'ThrottlerException: Too Many Requests' });
      }
    }),
);

function count(limiter: RateLimiter | undefined, endpoint: HttpApiEndpoint.Top, userId?: UserId) {
  return throttle(
    limiter,
    `${endpoint.method} ${endpoint.path}`,
    Context.getOrUndefined(endpoint.annotations, Throttled),
    userId,
  );
}

type Middleware = Layer.Layer<Authenticated | Ingress | Public | SignedIn, never, Auth | EventProducerScope>;

/** Every route shares one limiter, or none when requests are not counted. */
export const middlewareLayer: {
  (limiter: RateLimiter | undefined, webOrigin: string | undefined): Middleware;
  (webOrigin: string | undefined): (limiter: RateLimiter | undefined) => Middleware;
} = dual(2, (limiter: RateLimiter | undefined, webOrigin: string | undefined): Middleware =>
  Layer.unwrap(
    Effect.gen(function* () {
      const authService = yield* Auth;
      const auth = authenticator(authService);
      const producerScope = yield* EventProducerScope;
      return Layer.mergeAll(
        Layer.succeed(Ingress)((handle, { endpoint }) =>
          Effect.gen(function* () {
            const request = yield* HttpServerRequest.HttpServerRequest;
            const startedAt = yield* Clock.currentTimeMillis;
            yield* HttpEffect.appendPreResponseHandler((_request, response) =>
              recordRequest(endpoint.method, endpoint.path, response.status, startedAt).pipe(Effect.as(response)),
            );
            const { text } = yield* parseBody(request);
            const language = parseAcceptLanguage(request.headers['accept-language']);
            if (endpoint.payload.size === 0) {
              return yield* handle.pipe(Effect.provideService(RequestLanguage, language));
            }
            return yield* handle.pipe(
              Effect.provideService(HttpServerRequest.HttpServerRequest, replay(request, text)),
              Effect.provideService(RequestLanguage, language),
            );
          }).pipe(
            Effect.provideService(EventProducerScope, producerScope),
            Effect.catchCause((cause) => settleFailure(cause, endpoint.method, endpoint.path)),
          ),
        ),
        Layer.succeed(Authenticated)({
          // The header is read here rather than taken as decoded: the scheme has to be
          // written exactly, and a missing token has its own answer.
          bearer: (handle, { endpoint }) =>
            Effect.gen(function* () {
              const { authorization } = (yield* HttpServerRequest.HttpServerRequest).headers;
              if (authorization === undefined || !Str.startsWith(authorization, 'Bearer ')) {
                return yield* Unauthorized.make({ message: 'missing_access_token' });
              }
              const userId = yield* auth.authenticate(Str.slice(authorization, 'Bearer '.length));
              yield* count(limiter, endpoint, userId);
              return yield* handle.pipe(Effect.provideService(CurrentUser, userId));
            }),
        }),
        Layer.succeed(SignedIn)((handle, { endpoint }) =>
          Effect.gen(function* () {
            const { authorization, origin, cookie } = (yield* HttpServerRequest.HttpServerRequest).headers;
            const fromWeb = webOrigin !== undefined && origin === webOrigin;
            if (fromWeb) {
              yield* HttpEffect.appendPreResponseHandler((_request, response) =>
                Effect.succeed(response.pipe(HttpServerResponse.setHeaders(webCorsHeaders(webOrigin)))),
              );
            }
            let userId: UserId;
            if (authorization !== undefined && Str.startsWith(authorization, 'Bearer ')) {
              userId = yield* auth.authenticate(Str.slice(authorization, 'Bearer '.length));
            } else if (fromWeb && cookie !== undefined) {
              userId = yield* auth.authenticateCookie(cookie);
            } else {
              return yield* Unauthorized.make({ message: 'missing_access_token' });
            }
            yield* count(limiter, endpoint, userId);
            return yield* handle.pipe(Effect.provideService(CurrentUser, userId));
          }),
        ),
        Layer.succeed(Public)((handle, { endpoint }) =>
          count(limiter, endpoint).pipe(Effect.andThen(handle)),
        ),
      );
    }),
  ),
);
