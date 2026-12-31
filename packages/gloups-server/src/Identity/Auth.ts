import { AsyncLocalStorage } from 'node:async_hooks';
import { BetterAuth } from '@alchemy.run/better-auth';
import { CloudflareD1 } from '@alchemy.run/better-auth/CloudflareD1';
import { AGENT_SCOPES, type AgentScope, OFFLINE_ACCESS, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@gloups/contracts';
import { PersonId } from '@gloups/domain/Person.id';
import type { BetterAuthPlugin } from 'better-auth';
import { bearer } from 'better-auth/plugins';
import { Array as Arr, ByteSize, Cause, Clock, Context, Duration, Effect, Layer, Option, Redacted, Ref, String as Str } from 'effect';
import { Digest, SecureRandom, Signature } from 'effect/crypto';
import { Headers as HttpHeaders, HttpServerError, HttpServerRequest, HttpServerResponse } from 'effect/http';
import { bindingContext } from '../binding-context.ts';
import { Settings } from '../Settings.ts';
import { AccountsDb } from './AccountsDb.ts';
import { digestToken } from './AgentToken.ts';
import { type AppleWebKey, appleClientSecret } from './AppleSecret.ts';
import { withoutPersona, withoutProviderTokens, withoutWhereabouts } from './Kept.ts';
import { isFromWeb, sharedCookieDomain } from './WebCookie.ts';

/** Google's and Apple's consoles hold the callbacks under it, so it never changes. */
export const SIGN_IN_PATH = '/api/auth';

/** Where agents reach a person's data. Its full address is what their tokens are bound to. */
export const MCP_PATH = '/mcp';

/** How long the app, the web and an agent stay signed in without being used. */
const SESSION = Duration.days(60);

/** What an agent asks for when it names nothing: reading, never writing. */
const DEFAULT_SCOPES: readonly AgentScope[] = ['meals:read', 'body:read', 'plan:read'];

/** Sign-in bodies are a few fields. */
const BODY_LIMIT = ByteSize.kibibytes(64);

/** Apple takes a secret for six months. */
const APPLE_SECRET_RENEWAL = Duration.days(30);

type SettingsRead = Settings['Service'];

/**
 * The context of the request being answered, for what Better Auth calls outside
 * any Effect. Only there does the Worker have somewhere to send its lines: what
 * is said with the context this service was built in is lost.
 */
const answering = new AsyncLocalStorage<Context.Context<never>>();

/** Runs what calls Better Auth so that what it calls back finds the request. */
const inRequest = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.contextWith((context: Context.Context<R>) =>
    Effect.promise((signal) =>
      answering.run(context, () => Effect.runPromiseExitWith(context)(effect, { signal })),
    ).pipe(Effect.flatten),
  );

/**
 * Agents register themselves, then send people to sign in on the web and say
 * yes. Their tokens are opaque and kept as digests, bound to the MCP endpoint,
 * and refreshed rather than long-lived.
 */
const agentAccess = Effect.fnUntraced(function* ({ hash, resource, web }: {
  readonly web: URL;
  readonly resource: string;
  /** How a token is kept. */
  readonly hash: (token: string) => Promise<string>;
}) {
  // A tenth of what the Worker would load at its start, which has a second to last.
  const { oauthProvider } = yield* Effect.promise(() => import('@better-auth/oauth-provider'));
  return oauthProvider({
    loginPage: new URL('/sign-in', web).href,
    consentPage: new URL('/consent', web).href,
    scopes: [...AGENT_SCOPES, OFFLINE_ACCESS],
    clientRegistrationDefaultScopes: [...DEFAULT_SCOPES, OFFLINE_ACCESS],
    clientRegistrationAllowedScopes: [...AGENT_SCOPES, OFFLINE_ACCESS],
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    clientRegistrationRequirePKCE: true,
    // Agents on a computer come back to a loopback address; the rest to https.
    clientRegistrationDefaultApplicationType: 'infer',
    grantTypes: ['authorization_code', 'refresh_token'],
    resources: [{ identifier: resource, name: 'Gloups', allowedScopes: [...AGENT_SCOPES, OFFLINE_ACCESS] }],
    // Each request builds its own instance, which would look for the resource again.
    resourceSeedScope: 'process',
    clientRegistrationDefaultResources: [resource],
    clientRegistrationAllowedResources: [resource],
    accessTokenExpiresIn: Duration.toSeconds('1 hour'),
    refreshTokenExpiresIn: Duration.toSeconds(SESSION),
    disableJwtPlugin: true,
    storeTokens: { hash },
  });
});

/** One link per identity at a provider, which Better Auth checks before it writes but does not enforce. */
const oneLinkPerIdentity: BetterAuthPlugin = {
  id: 'one-link-per-identity',
  schema: {
    account: {
      fields: {},
      indexes: [{ name: 'account_providerId_accountId_uidx', unique: true, fields: ['providerId', 'accountId'] }],
    },
  },
};

const inSignIn = Effect.annotateLogs('gloups.operation', 'sign_in');

/**
 * The secret Apple wants from the web's sign-in, signed when first needed and
 * again each month. Better Auth asks for it with every request, whoever sent
 * it, so a key that cannot sign is said once and gives none: only Apple on the
 * web then fails.
 */
function appleSecret(key: AppleWebKey) {
  const kept = Ref.makeUnsafe({ secret: '', renewAt: 0 });
  return Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    const { secret, renewAt } = yield* Ref.get(kept);
    if (now < renewAt) return secret;
    const signed = yield* appleClientSecret(key).pipe(
      Effect.catchTag('AppleKeyRefused', (error) => error.pipe(Cause.fail, Effect.logError, inSignIn, Effect.as(''))),
    );
    yield* Ref.set(kept, { secret: signed, renewAt: now + Duration.toMillis(APPLE_SECRET_RENEWAL) });
    return signed;
  });
}

const socialProviders = Effect.fn('Auth.socialProviders')(function* ({ google, apple }: SettingsRead) {
  const web = Option.flatMap(apple, (found) => found.web);
  const signing = yield* Effect.context<Signature.Signature | SecureRandom.SecureRandom>().pipe(
    Effect.map(Context.pick(Signature.Signature, SecureRandom.SecureRandom)),
  );
  const secret = Option.match(web, {
    onNone: () => Effect.succeed(''),
    onSome: (key) => Effect.provideContext(appleSecret(key), signing),
  });
  const context = yield* Effect.context<never>();
  return {
    // Google signs a token for whichever client asked: iOS, Android or web. The
    // web's own redirect, from the first client, also needs its secret.
    ...Option.match(google, {
      onNone: () => ({}),
      onSome: ({ clientIds, webSecret }) => ({
        google: {
          clientId: [...clientIds],
          ...Option.match(webSecret, { onNone: () => ({}), onSome: (found) => ({ clientSecret: Redacted.value(found) }) }),
        },
      }),
    }),
    // The phone's native sheet signs for the bundle id, the web for a Services ID.
    ...Option.match(apple, {
      onNone: () => ({}),
      onSome: ({ audiences }) => {
        const service = Option.map(web, ({ serviceId }) => serviceId);
        return {
          apple: () =>
            secret.pipe(
              Effect.map((clientSecret) => ({
                clientId: Option.getOrElse(service, () => audiences[0] ?? ''),
                audience: Arr.dedupe([...audiences, ...Option.toArray(service)]),
                clientSecret,
              })),
              Effect.runPromiseWith(answering.getStore() ?? context),
            ),
        };
      },
    }),
  };
});

const makeBetterAuth = Effect.fn('Auth.betterAuth')(function* (settings: SettingsRead, resource: string) {
  const { apiUrl, apple, webUrl } = settings;
  const context = yield* Effect.context<never>();
  const digest = yield* Digest.Digest;
  // Better Auth awaits it, and knows no Effect.
  const hash = (token: string) => digestToken(token).pipe(Effect.provideService(Digest.Digest, digest), Effect.runPromiseWith(context));
  // The deploy makes the tables of what it finds here. A preview learns where
  // its web is only once both are deployed, and needs the agents' ones then.
  const deploying = globalThis.__ALCHEMY_RUNTIME__ !== true;
  const agents = yield* webUrl.pipe(
    Option.orElse(() => (deploying ? Option.some(apiUrl) : Option.none())),
    Option.toArray,
    Effect.forEach((web) => agentAccess({ web, resource, hash }), { concurrency: 1 }),
  );
  const trusted = Arr.getSomes([
    Option.map(webUrl, (web) => web.origin),
    // Apple posts its answer back from its own site.
    apple.pipe(
      Option.flatMap(({ web }) => web),
      Option.as('https://appleid.apple.com'),
    ),
  ]);
  const cookieDomain = Option.flatMap(webUrl, (web) => sharedCookieDomain({ api: apiUrl, web }));
  return yield* BetterAuth({
    appName: 'Gloups',
    baseURL: apiUrl.origin,
    basePath: SIGN_IN_PATH,
    secret: settings.authSecret,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
    },
    socialProviders: yield* socialProviders(settings),
    session: { expiresIn: Duration.toSeconds(SESSION), updateAge: Duration.toSeconds('1 day') },
    databaseHooks: {
      user: {
        create: { before: (user) => Promise.resolve({ data: withoutPersona(user) }) },
        update: { before: (user) => Promise.resolve({ data: withoutPersona(user) }) },
      },
      session: {
        create: { before: (session) => Promise.resolve({ data: withoutWhereabouts(session) }) },
      },
      account: {
        create: { before: (account) => Promise.resolve({ data: withoutProviderTokens(account) }) },
        update: { before: (account) => Promise.resolve({ data: withoutProviderTokens(account) }) },
      },
    },
    plugins: [bearer({ requireSignature: true }), oneLinkPerIdentity, ...agents],
    trustedOrigins: trusted,
    advanced: {
      database: { generateId: 'uuid' },
      ipAddress: { disableIpTracking: true },
      ...Option.match(cookieDomain, {
        onNone: () => ({}),
        onSome: (domain) => ({ crossSubDomainCookies: { enabled: true, domain } }),
      }),
    },
    // The API counts requests itself, and sends nothing to anyone.
    rateLimit: { enabled: false },
    telemetry: { enabled: false },
    experimental: { instrumentation: { enabled: false } },
    // Its messages are fixed text; what comes with them may name a person.
    logger: {
      level: 'warn',
      log: (level, message) => {
        const log = level === 'error' ? Effect.logError : Effect.logWarning;
        Effect.runForkWith(answering.getStore() ?? context)(log('Sign-in', message).pipe(inSignIn));
      },
    },
  });
});

/**
 * Better Auth endpoints Gloups does not offer. Its consent edits leave an
 * agent's tokens working, so access is taken back through `AgentGrants`
 * instead, and nobody here administers clients. No screen changes a password,
 * and whoever holds a stolen session must not guess it there.
 */
function isWithheld(path: string) {
  return (
    path === `${SIGN_IN_PATH}/oauth2/delete-consent` ||
    path === `${SIGN_IN_PATH}/oauth2/update-consent` ||
    path === `${SIGN_IN_PATH}/change-password` ||
    path === `${SIGN_IN_PATH}/verify-password` ||
    Str.startsWith(path, `${SIGN_IN_PATH}/admin/`)
  );
}

/**
 * Pages a browser opens itself, sent by an agent or by Google and Apple, so
 * any `Origin` they show is someone else's. Apple even posts its answer.
 */
const BROWSER_PATHS = [`${SIGN_IN_PATH}/oauth2/authorize`, `${SIGN_IN_PATH}/callback/`];

const refused = (statusCode: number, message: string) =>
  HttpServerResponse.jsonUnsafe({ statusCode, message }, { status: statusCode });

function withoutCookies(response: Response) {
  const headers = new Headers(response.headers);
  headers.delete('set-cookie');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

const makeAuth = Effect.gen(function* () {
  const settings = yield* Settings;
  const resource = new URL(MCP_PATH, settings.apiUrl).href;
  const betterAuth = yield* makeBetterAuth(settings, resource);
  const host = yield* bindingContext;

  /**
   * One request to `/api/auth`, answered. The app holds a bearer token: a
   * cookie would be kept by the phone's own networking and sent back unasked,
   * so none goes either way. The web's pages, and the redirects a browser
   * follows while signing in there, keep the session in one.
   */
  const respond = Effect.gen(function* () {
    const request = yield* HttpServerRequest.HttpServerRequest;
    const url = new URL(request.url, settings.apiUrl);
    if (isWithheld(url.pathname)) return refused(404, 'not_found');

    const { cookie, 'content-length': _length, ...headers } = request.headers;
    const inBrowser = Arr.some(BROWSER_PATHS, (path) => Str.startsWith(url.pathname, path));
    const cookies =
      inBrowser ||
      (isFromWeb({ request, web: settings.webUrl }) && (headers.origin !== undefined || cookie !== undefined));

    const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
    const body = hasBody ? yield* request.arrayBuffer : undefined;
    const sent = new Request(url, {
      method: request.method,
      headers: cookies && cookie !== undefined ? { ...headers, cookie } : headers,
      body,
    });
    const response = yield* betterAuth.auth.pipe(
      Effect.flatMap((auth) => Effect.promise(() => auth.handler(sent))),
      inRequest,
    );
    return HttpServerResponse.fromWeb(cookies ? response : withoutCookies(response));
  }).pipe(
    Effect.provideService(HttpServerRequest.MaxBodySize, BODY_LIMIT),
    Effect.catchTag('HttpServerError', ({ reason }) =>
      Effect.succeed(
        reason instanceof HttpServerError.RequestParseError && reason.reason === 'BodyTooLarge'
          ? refused(413, 'request entity too large')
          : refused(400, 'invalid_body'),
      ),
    ),
    Effect.provideContext(host),
  );

  /**
   * Whose session this request holds: the app's signed token, or the web's
   * cookie when the web itself sent the request. An agent's token holds none.
   */
  const caller = Effect.fn('Auth.caller')(function* (sent: {
    readonly authorization: string | undefined;
    readonly request: Option.Option<HttpServerRequest.HttpServerRequest>;
  }) {
    const cookie = sent.request.pipe(
      Option.filter((request) => isFromWeb({ request, web: settings.webUrl })),
      Option.flatMap((request) => HttpHeaders.get(request.headers, 'cookie')),
    );
    const headers = new Headers();
    if (sent.authorization !== undefined) headers.set('authorization', sent.authorization);
    if (Option.isSome(cookie)) headers.set('cookie', cookie.value);
    const session = yield* betterAuth.getSession(headers).pipe(
      inRequest,
      // A session that opens nothing is refused; anything else is an outage, not a sign-out.
      Effect.catchIf(
        ({ statusCode }) => statusCode === 401,
        () => Effect.succeed(null),
      ),
      Effect.orDie,
      Effect.provideContext(host),
    );
    return Option.map(Option.fromNullOr(session), ({ user }) => PersonId.make(user.id));
  });

  return {
    /** Better Auth itself, built for one request, for what this service does not cover. */
    instance: betterAuth.auth,
    respond,
    caller,
    /** Where agents reach data. None until a web sign-in page exists, and then no agent connects. */
    agentResource: Option.as(settings.webUrl, resource),
  };
});

/**
 * Better Auth, on the accounts' own database. What it keeps of a person is an
 * address: never a name, a picture, a place or a provider's token.
 */
export class Auth extends Context.Service<Auth, Effect.Success<typeof makeAuth>>()('@gloups/server/Identity/Auth') {}

export const AuthLive = Layer.effect(Auth, makeAuth).pipe(
  Layer.provide([
    CloudflareD1(AccountsDb),
    Digest.layerWebCrypto,
    Signature.layerWebCrypto.pipe(Layer.provideMerge(SecureRandom.layerWebCrypto)),
  ]),
);
