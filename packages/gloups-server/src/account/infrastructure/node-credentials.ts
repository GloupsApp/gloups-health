import { createHash, randomBytes } from 'node:crypto';
import { RECOVERY_ALPHABET, RECOVERY_CODE_LENGTH } from '@gloups/contracts';
import { Effect, Layer, Redacted } from 'effect';
import jwt from 'jsonwebtoken';
import type { AuthConfig } from '../../config';
import { Credentials } from '../application/credentials';

export function credentialsLayer(config: AuthConfig) {
  return Layer.succeed(
    Credentials,
    Credentials.of({
      hash: (secret) => createHash('sha256').update(secret).digest('hex'),
      signAccessToken: (userId) =>
        jwt.sign({ sub: userId }, Redacted.value(config.jwtSecret), {
          algorithm: 'HS256',
          expiresIn: config.accessTokenTtlSeconds,
        }),
      verifyAccessToken: (token) =>
        Effect.try({
          try: () => jwt.verify(token, Redacted.value(config.jwtSecret), { algorithms: ['HS256'] }),
          catch: () => null,
        }).pipe(
          Effect.map((payload) =>
            typeof payload === 'string' || typeof payload.sub !== 'string' || payload.sub.length === 0
              ? null
              : payload.sub,
          ),
          Effect.orElseSucceed(() => null),
        ),
      newRefreshToken: () => randomBytes(48).toString('base64url'),
      newRecoveryCode: () =>
        Array.from(randomBytes(RECOVERY_CODE_LENGTH), (byte) => RECOVERY_ALPHABET[byte & 31]).join(''),
    }),
  );
}
