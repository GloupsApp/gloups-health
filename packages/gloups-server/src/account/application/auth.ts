import { Context, Effect, Layer } from 'effect';
import type { UserId } from '../../shared/domain/user-id';
import { InvalidSession } from '../domain/errors';
import { Identity } from './identity';

export class Auth extends Context.Service<
  Auth,
  {
    /** Who is asking. A deleted account has no sessions left, so it fails here too. */
    authenticate(token: string): Effect.Effect<UserId, InvalidSession>;
    /** Who is asking from the web, by its session cookie. */
    authenticateCookie(cookie: string): Effect.Effect<UserId, InvalidSession>;
    /** Sign-up, sign-in and sign-out, answered by the identity provider. */
    signIn(request: Request): Effect.Effect<Response>;
  }
>()('@gloups/server/account/application/auth') {
  static readonly layer = Layer.effect(
    Auth,
    Effect.gen(function* () {
      const identity = yield* Identity;

      const authenticate = Effect.fn('Auth.authenticate')(function* (token: string) {
        const userId = yield* identity.sessionOwner(token);
        if (userId === null) return yield* InvalidSession.make({});
        return userId;
      });

      const authenticateCookie = Effect.fn('Auth.authenticateCookie')(function* (cookie: string) {
        const userId = yield* identity.cookieOwner(cookie);
        if (userId === null) return yield* InvalidSession.make({});
        return userId;
      });

      const signIn = Effect.fn('Auth.signIn')(function* (request: Request) {
        return yield* identity.respond(request);
      });

      return Auth.of({ authenticate, authenticateCookie, signIn });
    }),
  );
}
