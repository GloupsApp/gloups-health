import { oauthProvider, oauthProviderAuthServerMetadata } from '@better-auth/oauth-provider';
import { oauthProviderResourceClient } from '@better-auth/oauth-provider/resource-client';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@gloups/contracts';
import { betterAuth } from 'better-auth';
import { isAPIError } from 'better-auth/api';
import { bearer } from 'better-auth/plugins';
import { Array as Arr, Clock, Effect, Function, Layer, Option, Redacted, String as Str } from 'effect';
import type { AuthConfig } from '../../config';
import { Database } from '../../db/database';
import { UserId } from '../../shared/domain/user-id';
import { Identity, MCP_PATH, SIGN_IN_PATH } from '../application/identity';
import { AGENT_SCOPES, DEFAULT_AGENT_SCOPES, OFFLINE_ACCESS } from '../domain/agent-access';
import { withoutPersona, withoutProviderTokens, withoutWhereabouts } from '../domain/identity';
import { agentGrants, digestToken } from './agent-grants';
import { appleClientSecret } from './apple-client-secret';
import { betterAuthDatabase } from './better-auth-database';

const DAY_SECONDS = 86_400;
const HOUR_SECONDS = 3_600;

/**
 * The cookie both sites read when the web lives beside the API, such as
 * gloups.app for my.gloups.app and api.gloups.app. None on one host, as in
 * development, where a host's cookie already reaches every port.
 */
export const sharedCookieDomain: {
  (web: URL): (api: URL) => string | undefined;
  (api: URL, web: URL): string | undefined;
} = Function.dual(2, (api: URL, web: URL): string | undefined => {
  if (api.hostname === web.hostname) return undefined;
  const parent = Arr.join(Str.split(web.hostname, '.').slice(1), '.');
  return Str.includes(parent, '.') && Str.endsWith(api.hostname, `.${parent}`) ? parent : undefined;
});

/**
 * Agents register themselves, then send people to sign in on the web and say
 * yes. Their tokens are opaque and kept as digests, bound to the MCP endpoint,
 * and refreshed rather than long-lived.
 */
function agentAccess(config: AuthConfig, web: URL, resource: string) {
  return oauthProvider({
    loginPage: new URL('/sign-in', web).href,
    consentPage: new URL('/consent', web).href,
    scopes: [...AGENT_SCOPES, OFFLINE_ACCESS],
    clientRegistrationDefaultScopes: [...DEFAULT_AGENT_SCOPES, OFFLINE_ACCESS],
    clientRegistrationAllowedScopes: [...AGENT_SCOPES, OFFLINE_ACCESS],
    allowDynamicClientRegistration: true,
    allowUnauthenticatedClientRegistration: true,
    clientRegistrationRequirePKCE: true,
    // Agents on a computer come back to a loopback address; the rest to https.
    clientRegistrationDefaultApplicationType: 'infer',
    grantTypes: ['authorization_code', 'refresh_token'],
    resources: [{ identifier: resource, name: 'Gloups', allowedScopes: [...AGENT_SCOPES, OFFLINE_ACCESS] }],
    clientRegistrationDefaultResources: [resource],
    clientRegistrationAllowedResources: [resource],
    accessTokenExpiresIn: HOUR_SECONDS,
    refreshTokenExpiresIn: config.sessionTtlDays * DAY_SECONDS,
    disableJwtPlugin: true,
    storeTokens: { hash: (token) => digestToken(token) },
  });
}

/** The Apple secret the web's sign-in signs with, renewed long before Apple stops taking it. */
interface AppleWebSecret {
  readonly serviceId: string;
  readonly current: () => string;
  readonly ensure: () => Effect.Effect<void>;
}

function socialProviders(config: AuthConfig, appleWeb: AppleWebSecret | undefined) {
  const [google] = config.googleClientIds;
  const [apple] = config.appleAudiences;
  const googleSecret = Redacted.value(config.googleClientSecret);
  return {
    // Google signs a token for whichever client asked: iOS, Android or web. The
    // web's own redirect, from the first client, also needs its secret.
    ...(google === undefined
      ? {}
      : {
          google: {
            clientId: [...config.googleClientIds],
            ...(googleSecret === '' ? {} : { clientSecret: googleSecret }),
          },
        }),
    // The phone's native sheet signs for the bundle id, the web for a Services ID.
    ...(apple === undefined
      ? {}
      : {
          apple: {
            clientId: appleWeb?.serviceId ?? apple,
            audience: [...new Set([...config.appleAudiences, ...(appleWeb === undefined ? [] : [appleWeb.serviceId])])],
            // Read on each sign-in, so a renewed secret applies without a restart.
            get clientSecret() {
              return appleWeb?.current() ?? '';
            },
          },
        }),
  };
}

const APPLE_SECRET_RENEWAL_MS = 30 * DAY_SECONDS * 1000;

/** Signs the Apple secret lazily on sign-in, then renews it every month on demand. */
function appleWebSecret(config: AuthConfig): AppleWebSecret | undefined {
  const { serviceId, teamId, keyId, privateKey } = config.appleWeb;
  if (Arr.some([serviceId, teamId, keyId, Redacted.value(privateKey)], (value) => value === '')) return undefined;
  const key = { serviceId, teamId, keyId, privateKey };
  let secret = '';
  let signedAt = Number.NEGATIVE_INFINITY;
  const ensure = () =>
    Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      if (secret !== '' && now - signedAt < APPLE_SECRET_RENEWAL_MS) return;
      secret = yield* appleClientSecret(key);
      signedAt = now;
    });
  return { serviceId, current: () => secret, ensure };
}

/**
 * Better Auth, on the API's own database. The app holds a signed session token
 * and sends it as a bearer, so no cookie is needed. What it keeps of a person
 * is decided in the domain: an address, never a name, a picture, a place or a
 * provider's token.
 */
export function identityLayer(config: AuthConfig) {
  return Layer.effect(
    Identity,
    Effect.gen(function* () {
      const db = yield* Database;
      const context = yield* Effect.context<never>();
      const { database, within } = betterAuthDatabase(db, context);
      const resource = new URL(MCP_PATH, config.baseUrl).href;
      const web = Option.getOrUndefined(config.webUrl);
      const cookieDomain = web === undefined ? undefined : sharedCookieDomain(config.baseUrl, web);
      const grants = agentGrants(db, resource);
      const apple = appleWebSecret(config);

      const auth = betterAuth({
        appName: 'Gloups',
        baseURL: config.baseUrl.origin,
        basePath: SIGN_IN_PATH,
        secret: Redacted.value(config.secret),
        database,
        emailAndPassword: {
          enabled: true,
          minPasswordLength: PASSWORD_MIN_LENGTH,
          maxPasswordLength: PASSWORD_MAX_LENGTH,
        },
        socialProviders: socialProviders(config, apple),
        session: { expiresIn: config.sessionTtlDays * DAY_SECONDS, updateAge: DAY_SECONDS },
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
        plugins: [
          bearer({ requireSignature: true }),
          ...(web === undefined ? [] : [agentAccess(config, web, resource)]),
        ],
        // Apple posts its answer back from its own site.
        trustedOrigins: [
          ...(web === undefined ? [] : [web.origin]),
          ...(apple === undefined ? [] : ['https://appleid.apple.com']),
        ],
        advanced: {
          database: { generateId: 'uuid' },
          ipAddress: { disableIpTracking: true },
          ...(cookieDomain === undefined ? {} : { crossSubDomainCookies: { enabled: true, domain: cookieDomain } }),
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
            Effect.runForkWith(context)(log('Sign-in', message));
          },
        },
      });

      const owner = (headers: Headers) =>
        within(() =>
          auth.api.getSession({ headers }).then(
            (current) => current?.user.id ?? null,
            (error: unknown) => {
              // A session that opens nothing is refused; anything else is an outage, not a sign-out.
              if (isAPIError(error) && error.statusCode === 401) return null;
              throw error;
            },
          ),
        ).pipe(Effect.map((found) => (found === null ? null : UserId.make(found))));

      const cookieOwner = Effect.fn('Identity.cookieOwner')(function* (cookie: string) {
        return yield* owner(new Headers({ cookie }));
      });

      const sessionOwner = Effect.fn('Identity.sessionOwner')(function* (token: string) {
        return yield* owner(new Headers({ authorization: `Bearer ${token}` }));
      });

      const respond = Effect.fn('Identity.respond')(function* (request: Request) {
        if (apple !== undefined) yield* apple.ensure();
        return yield* within(() => auth.handler(request));
      });

      const serverMetadata = oauthProviderAuthServerMetadata(auth);
      const resourceClient = oauthProviderResourceClient(auth).getActions();

      const agentGrant = Effect.fn('Identity.agentGrant')(function* (token: string) {
        return web === undefined ? null : yield* grants.grant(token);
      });

      const authorizationServerMetadata = Effect.fn('Identity.authorizationServerMetadata')(function* (
        request: Request,
      ) {
        return yield* within(() => serverMetadata(request));
      });

      const protectedResourceMetadata = Effect.fn('Identity.protectedResourceMetadata')(function* () {
        const metadata = yield* within(() =>
          resourceClient.getProtectedResourceMetadata({
            resource,
            authorization_servers: [new URL(SIGN_IN_PATH, config.baseUrl).href],
            scopes_supported: [...AGENT_SCOPES],
            bearer_methods_supported: ['header'],
            resource_name: 'Gloups',
          }),
        );
        // Tokens here are bearer tokens: advertising proof-of-possession would invite a binding nobody checks.
        const { dpop_signing_alg_values_supported: _dpop, ...bearerOnly } = metadata;
        return Response.json(bearerOnly, { headers: { 'cache-control': 'public, max-age=3600' } });
      });

      return Identity.of({
        sessionOwner,
        cookieOwner,
        respond,
        agentResource: web === undefined ? null : resource,
        agentGrant,
        connectedAgents: grants.connected,
        disconnect: grants.disconnect,
        authorizationServerMetadata,
        protectedResourceMetadata,
      });
    }),
  );
}
