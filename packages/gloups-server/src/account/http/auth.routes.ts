import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../../http/api';
import { ConflictException, UnauthorizedException } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { created } from '../../http/request';
import type { Auth } from '../application/auth';
import type {
  AccountGone,
  InstallationInUse,
  InvalidAccessToken,
  InvalidRecoveryCode,
  InvalidRefreshToken,
} from '../domain/errors';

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

export function authRoutes(auth: Auth['Service']) {
  return HttpApiBuilder.group(GloupsApi, 'auth', (handlers) =>
    handlers
      .handle('anonymous', ({ payload }) => auth.signInAnonymously(payload.installationId).pipe(created))
      .handle('recover', ({ payload }) =>
        auth.recover(payload.code, payload.installationId).pipe(Effect.mapError(httpFailure), created),
      )
      .handle('refresh', ({ payload }) =>
        auth.rotate(payload.refreshToken).pipe(Effect.mapError(httpFailure), created),
      )
      .handle('recoveryCode', () =>
        CurrentUser.use((userId) =>
          auth.createRecoveryCode(userId).pipe(
            Effect.mapError(httpFailure),
            Effect.map((code) => ({ code })),
          ),
        ).pipe(created),
      ),
  );
}
