import { Array as Arr, ByteSize, Effect, Layer, Option, pipe, Schema, String as Str } from 'effect';
import { Digest } from 'effect/crypto';
import { HttpRouter, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { digestToken } from '../Identity/AgentToken.ts';
import { Auth, SIGN_IN_PATH } from '../Identity/Auth.ts';
import { callerAddress, type PerMinute, RateLimits, USUAL } from './RateLimits.ts';

const PASSWORD_SIGN_IN = `${SIGN_IN_PATH}/sign-in/email`;

/** A password tried by hand, not by a script. */
const PASSWORDS: PerMinute = 5;

/** The endpoints people and agents use. They also name the route in what the API counts. */
const LIMITS: Readonly<Record<string, PerMinute>> = {
  [PASSWORD_SIGN_IN]: PASSWORDS,
  [`${SIGN_IN_PATH}/sign-up/email`]: PASSWORDS,
  [`${SIGN_IN_PATH}/sign-in/social`]: 10,
  [`${SIGN_IN_PATH}/sign-out`]: USUAL,
  [`${SIGN_IN_PATH}/get-session`]: USUAL,
  // Agents register themselves without an account, so each address gets a few.
  [`${SIGN_IN_PATH}/oauth2/register`]: 5,
  [`${SIGN_IN_PATH}/oauth2/authorize`]: 30,
  [`${SIGN_IN_PATH}/oauth2/token`]: 30,
  [`${SIGN_IN_PATH}/oauth2/consent`]: 10,
  [`${SIGN_IN_PATH}/oauth2/revoke`]: 30,
};

/** Any other counts as one, so that no path a stranger types becomes a name. */
const OTHER = `${SIGN_IN_PATH}/*`;

/** `Auth.respond` reads the same body again, already held, so this limit is the one that counts. */
const BODY_LIMIT = ByteSize.kibibytes(64);

const Tried = Schema.Struct({ email: Schema.String });

/** A digest of the address a password is tried on, read as Better Auth reads it: from JSON or from a form. */
const triedAccount = Effect.gen(function* () {
  const request = yield* HttpServerRequest.HttpServerRequest;
  const type = pipe(request.headers['content-type'] ?? '', Str.split(';'), Arr.headNonEmpty, Str.trim, Str.toLowerCase);
  const { email } = yield* type === 'application/x-www-form-urlencoded'
    ? HttpServerRequest.schemaBodyUrlParams(Tried)
    : HttpServerRequest.schemaBodyJson(Tried);
  return yield* digestToken(Str.toLowerCase(email));
}).pipe(Effect.provideService(HttpServerRequest.MaxBodySize, BODY_LIMIT), Effect.option);

const tooMany = HttpServerResponse.jsonUnsafe(
  { statusCode: 429, message: 'too_many_requests' },
  { status: 429, headers: { 'retry-after': '60' } },
);

/**
 * Better Auth's endpoints, under the API's own limits. Passwords are also
 * counted by the account they are tried on, so that many addresses together
 * get no more tries at one account.
 */
export const SignInRoutes = Effect.gen(function* () {
  const auth = yield* Auth;
  const limits = yield* RateLimits;
  const digest = yield* Digest.Digest;
  return HttpRouter.add(
    '*',
    `${SIGN_IN_PATH}/*`,
    Effect.gen(function* () {
      const request = yield* HttpServerRequest.HttpServerRequest;
      const { pathname } = new URL(request.url, 'http://localhost');
      const limit = LIMITS[pathname];
      const path = limit === undefined ? OTHER : pathname;
      yield* Effect.annotateCurrentSpan('http.route', path);

      const route = `${request.method} ${path}`;
      const caller = yield* callerAddress;
      if (!(yield* limits.allow({ route, caller, perMinute: limit ?? USUAL }))) return tooMany;

      if (pathname === PASSWORD_SIGN_IN) {
        // Bodies nobody can read count as one account: Better Auth refuses them, and says why.
        const account = yield* triedAccount.pipe(
          Effect.map(Option.getOrElse(() => 'unread')),
          Effect.provideService(Digest.Digest, digest),
        );
        if (!(yield* limits.allow({ route: `${route} account`, caller: account, perMinute: PASSWORDS }))) return tooMany;
      }
      return yield* auth.respond;
    }),
  );
}).pipe(Layer.unwrap, Layer.provide(Digest.layerWebCrypto));
