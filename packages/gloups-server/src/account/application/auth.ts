import { Clock, Context, Effect, Layer } from 'effect';
import { formatRecoveryCode, recoveryParties, type TokenPair } from '../domain/auth';
import {
  AccountGone,
  InstallationInUse,
  InvalidAccessToken,
  InvalidRecoveryCode,
  InvalidRefreshToken,
} from '../domain/errors';
import { Accounts } from './accounts';
import { Credentials } from './credentials';

const DAY_MS = 86_400_000;

export class Auth extends Context.Service<
  Auth,
  {
    signInAnonymously(installationId: string): Effect.Effect<TokenPair & { userId: string }>;
    /** Refresh tokens are single use: the old one is revoked as the new one is issued. */
    rotate(token: string): Effect.Effect<TokenPair, InvalidRefreshToken>;
    /** A fresh code, which replaces any earlier one. */
    createRecoveryCode(userId: string): Effect.Effect<string, AccountGone>;
    /** Moves the account to this installation, spending the code and revoking its old refresh tokens. */
    recover(
      code: string,
      installationId: string,
    ): Effect.Effect<TokenPair & { userId: string }, InvalidRecoveryCode | InstallationInUse>;
    verifyAccessToken(token: string): Effect.Effect<string, InvalidAccessToken>;
    userExists(userId: string): Effect.Effect<boolean>;
  }
>()('gloups/account/Auth') {
  static layer(options: { readonly refreshTtlDays: number }) {
    return Layer.effect(
      Auth,
      Effect.gen(function* () {
        const accounts = yield* Accounts;
        const credentials = yield* Credentials;

        const issueTokens = Effect.fnUntraced(function* (userId: string) {
          const now = yield* Clock.currentTimeMillis;
          const accessToken = yield* credentials.signAccessToken(userId);
          const refreshToken = yield* credentials.newRefreshToken;
          yield* accounts.storeRefreshToken(
            userId,
            yield* credentials.hash(refreshToken),
            new Date(now + options.refreshTtlDays * DAY_MS),
          );
          return { accessToken, refreshToken } satisfies TokenPair;
        });

        const signInAnonymously = Effect.fn('Auth.signInAnonymously')(function* (installationId: string) {
          return yield* accounts.transact(
            Effect.gen(function* () {
              const userId = yield* accounts.forInstallation(installationId);
              return { ...(yield* issueTokens(userId)), userId };
            }),
          );
        });

        const rotate = Effect.fn('Auth.rotate')(function* (token: string) {
          const hash = yield* credentials.hash(token);
          return yield* accounts.transact(
            Effect.gen(function* () {
              // Recovery takes the same account lock before revoking its tokens.
              const userId = yield* accounts.lockByRefreshToken(hash);
              if (userId === undefined) return yield* new InvalidRefreshToken();

              const now = new Date(yield* Clock.currentTimeMillis);
              const spent = yield* accounts.spendRefreshToken(hash, now);
              if (!spent) return yield* new InvalidRefreshToken();

              return yield* issueTokens(userId);
            }),
          );
        });

        const createRecoveryCode = Effect.fn('Auth.createRecoveryCode')(function* (userId: string) {
          const code = yield* credentials.newRecoveryCode;
          const now = new Date(yield* Clock.currentTimeMillis);
          const saved = yield* accounts.setRecoveryCode(userId, yield* credentials.hash(code), now);
          if (!saved) return yield* new AccountGone();
          return formatRecoveryCode(code);
        });

        const recover = Effect.fn('Auth.recover')(function* (code: string, installationId: string) {
          const hash = yield* credentials.hash(code);
          return yield* accounts.transact(
            Effect.gen(function* () {
              const candidates = yield* accounts.lockForRecovery(hash, installationId);
              const { owner, displaced } = recoveryParties(candidates, hash, installationId);
              if (owner === undefined) return yield* new InvalidRecoveryCode();

              if (displaced !== undefined) {
                if (yield* accounts.hasHistory(displaced.id)) return yield* new InstallationInUse();
                yield* accounts.remove(displaced.id);
              }

              yield* accounts.moveTo(owner.id, installationId);
              yield* accounts.revokeRefreshTokens(owner.id, new Date(yield* Clock.currentTimeMillis));
              return { ...(yield* issueTokens(owner.id)), userId: owner.id };
            }),
          );
        });

        const verifyAccessToken = Effect.fn('Auth.verifyAccessToken')(function* (token: string) {
          const userId = yield* credentials.verifyAccessToken(token);
          if (userId === null) return yield* new InvalidAccessToken();
          return userId;
        });

        const userExists = Effect.fn('Auth.userExists')(function* (userId: string) {
          return yield* accounts.exists(userId);
        });

        return Auth.of({
          signInAnonymously,
          rotate,
          createRecoveryCode,
          recover,
          verifyAccessToken,
          userExists,
        });
      }),
    );
  }
}
