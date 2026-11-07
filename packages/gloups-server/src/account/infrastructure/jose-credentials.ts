import { RECOVERY_ALPHABET, RECOVERY_CODE_LENGTH } from '@gloups/contracts';
import { Clock, Effect, Layer, Redacted, Schema } from 'effect';
import { Digest, Mac, SecureRandom } from 'effect/crypto';
import { Base64Url } from 'effect/encoding';
import { Jwk, Jwt } from 'effect/jose';
import type { AuthConfig } from '../../config';
import { Credentials } from '../application/credentials';

const accessClaims = Schema.Struct({
  sub: Schema.NonEmptyString,
  iat: Schema.Finite,
  exp: Schema.Finite,
});

const utf8 = new TextEncoder();

export function credentialsLayer(config: AuthConfig) {
  return Layer.effect(
    Credentials,
    Effect.gen(function* () {
      const digest = yield* Digest.Digest;
      const mac = yield* Mac.Mac;
      const random = yield* SecureRandom.SecureRandom;
      // The config has already refused a secret too short to import.
      const key = yield* Jwk.importSecret(
        Redacted.make({ kty: 'oct', k: Base64Url.encode(Redacted.value(config.jwtSecret)) } as const),
        'HS256',
      ).pipe(Effect.orDie);

      return Credentials.of({
        hash: (secret) => digest.digestHex(Digest.sha256, utf8.encode(secret)),
        signAccessToken: (userId) =>
          Effect.gen(function* () {
            const issuedAt = Math.floor((yield* Clock.currentTimeMillis) / 1000);
            const claims = { sub: userId, iat: issuedAt, exp: issuedAt + config.accessTokenTtlSeconds };
            return Redacted.value(yield* Jwt.sign(accessClaims, claims, key, { typ: 'JWT' }));
          }).pipe(Effect.provideService(Mac.Mac, mac), Effect.orDie),
        verifyAccessToken: (token) =>
          Jwt.verify(accessClaims, token, key, { requiredClaims: ['exp'] }).pipe(
            Effect.map(({ claims }) => claims.sub),
            Effect.provideService(Mac.Mac, mac),
            Effect.orElseSucceed(() => null),
          ),
        newRefreshToken: Effect.map(random.randomBytes(48), Base64Url.encode),
        newRecoveryCode: Effect.map(random.randomBytes(RECOVERY_CODE_LENGTH), (bytes) =>
          Array.from(bytes, (byte) => RECOVERY_ALPHABET[byte & 31]).join(''),
        ),
      });
    }),
  );
}
