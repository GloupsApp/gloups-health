import { ByteSize, Clock, Effect, Layer } from 'effect';
import { HttpEffect, HttpRouter, HttpServerError, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { throttle } from '../../http/middleware';
import type { RateLimiter, Throttle } from '../../http/rate-limit';
import { settleFailure } from '../../http/request';
import { recordRequest } from '../../observability/operations';
import { Auth } from '../application/auth';
import { SIGN_IN_PATH } from '../application/identity';

const MINUTE = 60_000;
const HOUR = 3_600_000;

/** A password tried by hand, not by a script. */
const passwordLimits: Throttle = { short: { ttl: MINUTE, limit: 5 }, long: { ttl: HOUR, limit: 30 } };

/**
 * The endpoints the app calls, each with its limits. They also name the route
 * in metrics and logs; any other path counts as one, so no path a stranger
 * types becomes a label.
 */
const routes: Record<string, Throttle | undefined> = {
  [`${SIGN_IN_PATH}/sign-up/email`]: passwordLimits,
  [`${SIGN_IN_PATH}/sign-in/email`]: passwordLimits,
  [`${SIGN_IN_PATH}/sign-in/social`]: { short: { ttl: MINUTE, limit: 10 } },
  [`${SIGN_IN_PATH}/sign-out`]: undefined,
  [`${SIGN_IN_PATH}/get-session`]: undefined,
};
const otherRoute = `${SIGN_IN_PATH}/*`;

/** Sign-in bodies are a few fields. */
const bodyLimit = ByteSize.kibibytes(64);

function refused(status: number, message: string) {
  return HttpServerResponse.jsonUnsafe({ statusCode: status, message }, { status });
}

/**
 * The app holds a bearer token. A cookie would be kept by the phone's own
 * networking and sent back without being asked, so none goes either way.
 */
function withoutCookies(response: Response) {
  const headers = new Headers(response.headers);
  headers.delete('set-cookie');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

const answer = (auth: Auth['Service'], limiter: RateLimiter | undefined) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const startedAt = yield* Clock.currentTimeMillis;
    const url = new URL(request.url, 'http://localhost');
    const route = url.pathname in routes ? url.pathname : otherRoute;
    yield* HttpEffect.appendPreResponseHandler((_request, response) =>
      recordRequest(request.method, route, response.status, startedAt).pipe(Effect.as(response)),
    );

    return yield* Effect.gen(function* () {
      yield* throttle(limiter, `${request.method} ${route}`, routes[route]);

      const encoding = request.headers['content-encoding']?.toLowerCase() ?? 'identity';
      if (encoding !== 'identity') return refused(415, `unsupported content encoding "${encoding}"`);

      const body = yield* request.arrayBuffer.pipe(
        Effect.provideService(HttpServerRequest.MaxBodySize, bodyLimit),
        Effect.mapError(({ reason }) =>
          reason instanceof HttpServerError.RequestParseError && reason.reason === 'BodyTooLarge'
            ? refused(413, 'request entity too large')
            : refused(400, 'invalid_body'),
        ),
      );

      const { cookie: _cookie, 'content-length': _length, ...headers } = request.headers;
      const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
      const response = yield* auth.signIn(
        new Request(url, { method: request.method, headers, body: hasBody ? body : undefined }),
      );
      return HttpServerResponse.fromWeb(withoutCookies(response));
    }).pipe(
      Effect.catchTag('TooManyRequests', ({ message }) => Effect.succeed(refused(429, message))),
      Effect.catchIf(HttpServerResponse.isHttpServerResponse, Effect.succeed),
      Effect.catchCause((cause) => settleFailure(cause, request.method, route)),
    );
  });

/** Better Auth's endpoints, under the API's own limits and metrics. */
export function signInRoutes(limiter: RateLimiter | undefined) {
  return Layer.unwrap(
    Effect.map(Effect.service(Auth), (auth) => HttpRouter.add('*', `${SIGN_IN_PATH}/*`, answer(auth, limiter))),
  );
}
