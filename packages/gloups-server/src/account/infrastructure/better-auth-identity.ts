import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@gloups/contracts';
import { betterAuth } from 'better-auth';
import { isAPIError } from 'better-auth/api';
import { bearer } from 'better-auth/plugins';
import { Effect, Layer, Redacted } from 'effect';
import type { AuthConfig } from '../../config';
import { Database } from '../../db/database';
import { UserId } from '../../shared/domain/user-id';
import { Identity, SIGN_IN_PATH } from '../application/identity';
import { withoutPersona, withoutProviderTokens, withoutWhereabouts } from '../domain/identity';
import { betterAuthDatabase } from './better-auth-database';

const DAY_SECONDS = 86_400;

function socialProviders(config: AuthConfig) {
  const [google] = config.googleClientIds;
  const [apple] = config.appleAudiences;
  return {
    // Google signs a token for whichever client asked: iOS, Android or web.
    ...(google === undefined ? {} : { google: { clientId: [...config.googleClientIds] } }),
    // The phone's native sheet signs for the bundle id, the web for a Services ID.
    ...(apple === undefined ? {} : { apple: { clientId: apple, audience: [...config.appleAudiences] } }),
  };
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
        socialProviders: socialProviders(config),
        session: { expiresIn: config.sessionTtlDays * DAY_SECONDS, updateAge: DAY_SECONDS },
        databaseHooks: {
          user: {
            create: { before: async (user) => ({ data: withoutPersona(user) }) },
            update: { before: async (user) => ({ data: withoutPersona(user) }) },
          },
          session: {
            create: { before: async (session) => ({ data: withoutWhereabouts(session) }) },
          },
          account: {
            create: { before: async (account) => ({ data: withoutProviderTokens(account) }) },
            update: { before: async (account) => ({ data: withoutProviderTokens(account) }) },
          },
        },
        plugins: [bearer({ requireSignature: true })],
        advanced: {
          database: { generateId: 'uuid' },
          ipAddress: { disableIpTracking: true },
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

      const sessionOwner = Effect.fn('Identity.sessionOwner')(function* (token: string) {
        const found = yield* within(() =>
          auth.api
            .getSession({ headers: new Headers({ authorization: `Bearer ${token}` }) })
            .then(
              (current) => current?.user.id ?? null,
              (error: unknown) => {
                // A token that opens nothing is refused; anything else is an outage, not a sign-out.
                if (isAPIError(error) && error.statusCode === 401) return null;
                throw error;
              },
            ),
        );
        return found === null ? null : UserId.make(found);
      });

      const respond = Effect.fn('Identity.respond')(function* (request: Request) {
        return yield* within(() => auth.handler(request));
      });

      return Identity.of({ sessionOwner, respond });
    }),
  );
}
