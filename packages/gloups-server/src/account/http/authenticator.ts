import { Effect } from 'effect';
import { Unauthorized } from '../../http/errors';
import type { Auth } from '../application/auth';

/** What `Authenticated` asks of authentication, with its failures in HTTP form. */
export function authenticator(auth: Auth['Service']) {
  return {
    verifyAccessToken: (token: string) =>
      auth
        .verifyAccessToken(token)
        .pipe(Effect.mapError(() => new Unauthorized({ message: 'invalid_access_token' }))),
    userExists: (userId: string) => auth.userExists(userId),
  };
}
