import { createHash, randomBytes } from 'node:crypto';
import { RECOVERY_ALPHABET, RECOVERY_CODE_LENGTH } from '@mioum/contracts';
import { and, eq, gte, isNull, or } from 'drizzle-orm';
import { Effect } from 'effect';
import jwt from 'jsonwebtoken';
import type { ConfigService } from '../config';
import type { Database } from '../db/database';
import { meal, refreshToken, user, weightEntry } from '../db/schema';
import { ConflictException, UnauthorizedException } from '../http/errors';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export class AuthService {
  private readonly jwtSecret: string;

  constructor(
    private readonly db: Database,
    private readonly config: ConfigService,
  ) {
    this.jwtSecret = config.getOrThrow('JWT_SECRET');
  }

  async signInAnonymously(installationId: string): Promise<TokenPair & { userId: string }> {
    return Effect.runPromise(
      this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const [account] = yield* tx
            .insert(user)
            .values({ installationId })
            .onConflictDoUpdate({ target: user.installationId, set: { installationId } })
            .returning({ id: user.id });
          const tokens = yield* this.issueTokens(tx, account.id);
          return { ...tokens, userId: account.id };
        }),
      ),
    );
  }

  private issueTokens(db: Pick<Database, 'insert'>, userId: string) {
    return Effect.gen({ self: this }, function* () {
      const accessToken = jwt.sign({ sub: userId }, this.jwtSecret, {
        algorithm: 'HS256',
        expiresIn: Number(this.config.get('JWT_ACCESS_TTL_SECONDS', '900')),
      });
      const token = randomBytes(48).toString('base64url');
      const days = Number(this.config.get('REFRESH_TTL_DAYS', '60'));
      yield* db.insert(refreshToken).values({
        userId,
        tokenHash: hashToken(token),
        expiresAt: new Date(Date.now() + days * 86_400_000),
      });
      return { accessToken, refreshToken: token };
    });
  }

  /** Refresh tokens are single use: the old one is revoked as the new one is issued. */
  async rotate(token: string): Promise<TokenPair> {
    const hash = hashToken(token);
    return Effect.runPromise(
      this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          // Recovery takes the same account lock before revoking its tokens.
          const [account] = yield* tx
            .select({ id: user.id })
            .from(user)
            .innerJoin(refreshToken, eq(refreshToken.userId, user.id))
            .where(eq(refreshToken.tokenHash, hash))
            .for('update', { of: user });
          if (!account) return yield* Effect.fail(new UnauthorizedException('invalid_refresh_token'));

          const now = new Date();
          const [revoked] = yield* tx
            .update(refreshToken)
            .set({ revokedAt: now })
            .where(
              and(eq(refreshToken.tokenHash, hash), isNull(refreshToken.revokedAt), gte(refreshToken.expiresAt, now)),
            )
            .returning({ id: refreshToken.id });
          if (!revoked) return yield* Effect.fail(new UnauthorizedException('invalid_refresh_token'));

          return yield* this.issueTokens(tx, account.id);
        }),
      ),
    );
  }

  /**
   * A fresh code, which replaces any earlier one. Sixty bits drawn at random,
   * so a plain sha256 is enough to keep it out of reach of a leaked database.
   */
  async createRecoveryCode(userId: string): Promise<string> {
    const code = Array.from(randomBytes(RECOVERY_CODE_LENGTH), (byte) => RECOVERY_ALPHABET[byte & 31]).join('');
    const [account] = await Effect.runPromise(
      this.db
        .update(user)
        .set({ recoveryCodeHash: hashToken(code), recoveryCodeAt: new Date() })
        .where(eq(user.id, userId))
        .returning({ id: user.id }),
    );
    if (!account) throw new UnauthorizedException('user_no_longer_exists');
    return code.replace(/(.{4})(?=.)/g, '$1-');
  }

  /** Moves the account to this installation, spending the code and revoking its old refresh tokens. */
  async recover(code: string, installationId: string): Promise<TokenPair & { userId: string }> {
    const hash = hashToken(code);
    return Effect.runPromise(
      this.db.transaction((tx) =>
        Effect.gen({ self: this }, function* () {
          const accounts = yield* tx
            .select({ id: user.id, installationId: user.installationId, recoveryCodeHash: user.recoveryCodeHash })
            .from(user)
            .where(or(eq(user.recoveryCodeHash, hash), eq(user.installationId, installationId)))
            .orderBy(user.id)
            .for('update');
          const owner = accounts.find((account) => account.recoveryCodeHash === hash);
          if (!owner) return yield* Effect.fail(new UnauthorizedException('invalid_recovery_code'));

          const here = accounts.find((account) => account.installationId === installationId);
          if (here && here.id !== owner.id) {
            const [meals, weights] = yield* Effect.all([
              tx.select({ id: meal.id }).from(meal).where(eq(meal.userId, here.id)).limit(1),
              tx.select({ id: weightEntry.id }).from(weightEntry).where(eq(weightEntry.userId, here.id)).limit(1),
            ]);
            if (meals.length > 0 || weights.length > 0) {
              return yield* Effect.fail(
                new ConflictException({
                  code: 'installation_in_use',
                  message:
                    'Ce téléphone a déjà ses propres repas ou pesées: efface ses données avant de récupérer ton compte.',
                }),
              );
            }
            yield* tx.delete(user).where(eq(user.id, here.id));
          }

          yield* tx
            .update(user)
            .set({ installationId, recoveryCodeHash: null, recoveryCodeAt: null })
            .where(eq(user.id, owner.id));
          yield* tx
            .update(refreshToken)
            .set({ revokedAt: new Date() })
            .where(and(eq(refreshToken.userId, owner.id), isNull(refreshToken.revokedAt)));
          const tokens = yield* this.issueTokens(tx, owner.id);
          return { ...tokens, userId: owner.id };
        }),
      ),
    );
  }

  async verifyAccessToken(token: string): Promise<string> {
    try {
      const payload = jwt.verify(token, this.jwtSecret, { algorithms: ['HS256'] });
      if (typeof payload !== 'string' && typeof payload.sub === 'string' && payload.sub.length > 0) return payload.sub;
    } catch {
      throw new UnauthorizedException('invalid_access_token');
    }
    throw new UnauthorizedException('invalid_access_token');
  }

  async userExists(userId: string): Promise<boolean> {
    const [account] = await Effect.runPromise(
      this.db.select({ id: user.id }).from(user).where(eq(user.id, userId)).limit(1),
    );
    return account !== undefined;
  }
}
