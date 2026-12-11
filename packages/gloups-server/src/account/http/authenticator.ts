import { Effect } from 'effect';
import { Unauthorized } from '../../http/errors';
import type { Auth } from '../application/auth';

/** What `Authenticated` asks of authentication, with its failure in HTTP form. */
export function authenticator(auth: Auth['Service']) {
  return {
    authenticate: (token: string) =>
      auth
        .authenticate(token)
        .pipe(Effect.mapError(() => Unauthorized.make({ message: 'invalid_access_token' }))),
    authenticateCookie: (cookie: string) =>
      auth
        .authenticateCookie(cookie)
        .pipe(Effect.mapError(() => Unauthorized.make({ message: 'invalid_session' }))),
  };
}
