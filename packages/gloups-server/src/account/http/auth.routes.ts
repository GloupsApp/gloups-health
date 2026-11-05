import { Effect } from 'effect';
import { BadRequestException, ConflictException, UnauthorizedException } from '../../http/errors';
import { z } from 'zod';
import { recoverSchema } from '@gloups/contracts';
import type { RouteRegistrar } from '../../http/router';
import type { Auth } from '../application/auth';
import type {
  AccountGone,
  InstallationInUse,
  InvalidAccessToken,
  InvalidRecoveryCode,
  InvalidRefreshToken,
} from '../domain/errors';

const anonymousSchema = z.object({
  installationId: z.string().min(8).max(128),
});

const refreshSchema = z.object({ refreshToken: z.string().min(16) });

type AuthFailure =
  | AccountGone
  | InstallationInUse
  | InvalidAccessToken
  | InvalidRecoveryCode
  | InvalidRefreshToken;

/** The one place an auth failure takes on an HTTP shape. */
function httpFailure(error: AuthFailure) {
  switch (error._tag) {
    case 'AccountGone':
      return new UnauthorizedException('user_no_longer_exists');
    case 'InvalidAccessToken':
      return new UnauthorizedException('invalid_access_token');
    case 'InvalidRecoveryCode':
      return new UnauthorizedException('invalid_recovery_code');
    case 'InvalidRefreshToken':
      return new UnauthorizedException('invalid_refresh_token');
    case 'InstallationInUse':
      return new ConflictException({
        code: 'installation_in_use',
        message:
          'Ce téléphone a déjà ses propres repas ou pesées: efface ses données avant de récupérer ton compte.',
      });
  }
}

/** What the router asks of authentication, with its failures in HTTP form. */
export function authenticator(auth: Auth['Service']) {
  return {
    verifyAccessToken: (token: string) => auth.verifyAccessToken(token).pipe(Effect.mapError(httpFailure)),
    userExists: (userId: string) => auth.userExists(userId),
  };
}

export type Authenticator = ReturnType<typeof authenticator>;

export function registerAuthRoutes(routes: RouteRegistrar, auth: Auth['Service']): void {
  routes.public(
    'POST',
    '/auth/anonymous',
    ({ body }) => {
      const parsed = anonymousSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return auth.signInAnonymously(parsed.data.installationId);
    },
    { body: true, throttle: { short: { ttl: 60_000, limit: 5 } } },
  );

  /** Unauthenticated and guessable in principle, so held far tighter than sign-in. */
  routes.public(
    'POST',
    '/auth/recover',
    ({ body }) => {
      const parsed = recoverSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return auth.recover(parsed.data.code, parsed.data.installationId).pipe(Effect.mapError(httpFailure));
    },
    {
      body: true,
      throttle: {
        short: { ttl: 60_000, limit: 5 },
        long: { ttl: 3_600_000, limit: 20 },
      },
    },
  );

  routes.public(
    'POST',
    '/auth/refresh',
    ({ body }) => {
      const parsed = refreshSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return auth.rotate(parsed.data.refreshToken).pipe(Effect.mapError(httpFailure));
    },
    { body: true },
  );

  routes.authenticated('POST', '/me/recovery-code', ({ userId }) =>
    Effect.gen(function* () {
      return { code: yield* auth.createRecoveryCode(userId).pipe(Effect.mapError(httpFailure)) };
    }),
  );
}
