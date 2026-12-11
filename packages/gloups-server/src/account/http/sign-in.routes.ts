import { Array as Arr, ByteSize, Clock, Effect, Function, Layer, Record as Rec, String as Str } from 'effect';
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
  // Agents register themselves without an account, so each address gets a few.
  [`${SIGN_IN_PATH}/oauth2/register`]: { short: { ttl: MINUTE, limit: 5 }, long: { ttl: HOUR, limit: 20 } },
  [`${SIGN_IN_PATH}/oauth2/authorize`]: { short: { ttl: MINUTE, limit: 30 } },
  [`${SIGN_IN_PATH}/oauth2/token`]: { short: { ttl: MINUTE, limit: 30 } },
  [`${SIGN_IN_PATH}/oauth2/consent`]: { short: { ttl: MINUTE, limit: 10 } },
  [`${SIGN_IN_PATH}/oauth2/revoke`]: { short: { ttl: MINUTE, limit: 30 } },
};
const otherRoute = `${SIGN_IN_PATH}/*`;

/**
 * Better Auth endpoints Gloups does not offer. Its consent edits leave an
 * agent's tokens working, so taking access back goes through
 * `DELETE /me/agents/:clientId` instead, and nobody here administers clients.
 */
export function isWithheld(path: string) {
  return (
    path === `${SIGN_IN_PATH}/oauth2/delete-consent` ||
    path === `${SIGN_IN_PATH}/oauth2/update-consent` ||
    Str.startsWith(path, `${SIGN_IN_PATH}/admin/`)
  );
}

/** Sign-in bodies are a few fields. */
const bodyLimit = ByteSize.kibibytes(64);

function refused(status: number, message: string) {
  return HttpServerResponse.jsonUnsafe({ statusCode: status, message }, { status });
}

/**
 * Pages a browser opens itself, sent by an agent or by Google and Apple, so
 * any Origin they show is someone else's. Apple even posts its answer. The app
 * never opens them; they read the web session's cookie and may set it.
 */
const browserPaths = [`${SIGN_IN_PATH}/oauth2/authorize`, `${SIGN_IN_PATH}/callback/`];

/**
 * The app holds a bearer token. A cookie would be kept by the phone's own
 * networking and sent back without being asked, so none goes either way.
 * The web is the exception: its pages, and the redirects a browser follows
 * while signing in there, keep the session in a cookie.
 */
export const speaksCookies: {
  (origin: string | undefined, path: string): (webOrigin: string | undefined) => boolean;
  (webOrigin: string | undefined, origin: string | undefined, path: string): boolean;
} = Function.dual(3, (webOrigin: string | undefined, origin: string | undefined, path: string): boolean => {
  if (webOrigin === undefined) return false;
  return origin === webOrigin || Arr.some(browserPaths, (browserPath) => Str.startsWith(path, browserPath));
});

function withoutCookies(response: Response) {
  const headers = new Headers(response.headers);
  headers.delete('set-cookie');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/** Lets the web's pages call sign-in with their cookie, and nobody else's. */
function corsHeaders(webOrigin: string) {
  return {
    'access-control-allow-origin': webOrigin,
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type, authorization',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

function withCors(response: Response, webOrigin: string) {
  const headers = new Headers(response.headers);
  for (const [name, value] of Rec.toEntries(corsHeaders(webOrigin))) headers.set(name, value);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

const answer = (auth: Auth['Service'], limiter: RateLimiter | undefined, webOrigin: string | undefined) =>
  Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const startedAt = yield* Clock.currentTimeMillis;
    const url = new URL(request.url, 'http://localhost');
    const route = url.pathname in routes ? url.pathname : otherRoute;
    yield* HttpEffect.appendPreResponseHandler((_request, response) =>
      recordRequest(request.method, route, response.status, startedAt).pipe(Effect.as(response)),
    );
    const fromWeb = webOrigin !== undefined && request.headers.origin === webOrigin;
    const cookies = speaksCookies(webOrigin, request.headers.origin, url.pathname);

    return yield* Effect.gen(function* () {
      if (isWithheld(url.pathname)) return refused(404, 'not_found');
      if (request.method === 'OPTIONS') {
        if (!fromWeb) return refused(403, 'origin_not_allowed');
        return HttpServerResponse.empty({ status: 204, headers: corsHeaders(webOrigin) });
      }
      yield* throttle(limiter, `${request.method} ${route}`, routes[route]);

      const sent = request.headers['content-encoding'];
      const encoding = sent === undefined ? 'identity' : Str.toLowerCase(sent);
      if (encoding !== 'identity') return refused(415, `unsupported content encoding "${encoding}"`);

      const body = yield* request.arrayBuffer.pipe(
        Effect.provideService(HttpServerRequest.MaxBodySize, bodyLimit),
        Effect.mapError(({ reason }) =>
          reason instanceof HttpServerError.RequestParseError && reason.reason === 'BodyTooLarge'
            ? refused(413, 'request entity too large')
            : refused(400, 'invalid_body'),
        ),
      );

      const { cookie, 'content-length': _length, ...headers } = request.headers;
      const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
      const response = yield* auth.signIn(
        new Request(url, {
          method: request.method,
          headers: cookies && cookie !== undefined ? { ...headers, cookie } : headers,
          body: hasBody ? body : undefined,
        }),
      );
      const kept = cookies ? response : withoutCookies(response);
      return HttpServerResponse.fromWeb(fromWeb ? withCors(kept, webOrigin) : kept);
    }).pipe(
      Effect.catchTag('TooManyRequests', ({ message }) => Effect.succeed(refused(429, message))),
      Effect.catchIf(HttpServerResponse.isHttpServerResponse, Effect.succeed),
      Effect.catchCause((cause) => settleFailure(cause, request.method, route)),
    );
  });

function routesFor(limiter: RateLimiter | undefined, webOrigin: string | undefined) {
  return Layer.unwrap(
    Auth.pipe(Effect.map((auth) => HttpRouter.add('*', `${SIGN_IN_PATH}/*`, answer(auth, limiter, webOrigin)))),
  );
}

/** Better Auth's endpoints, under the API's own limits and metrics. */
export const signInRoutes: {
  (webOrigin: string | undefined): (limiter: RateLimiter | undefined) => ReturnType<typeof routesFor>;
  (limiter: RateLimiter | undefined, webOrigin: string | undefined): ReturnType<typeof routesFor>;
} = Function.dual(2, routesFor);
