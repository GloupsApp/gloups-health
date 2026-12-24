import { Clock, Effect, pipe, Redacted, Schema, String as Str } from 'effect';
import { Base64 } from 'effect/encoding';
import { Jwk, Jwt } from 'effect/jose';

/** Apple refuses a client secret meant to last longer than six months. */
const LIFETIME_SECONDS = 180 * 86_400;

export interface AppleWebKey {
  readonly serviceId: string;
  readonly teamId: string;
  readonly keyId: string;
  readonly privateKey: Redacted.Redacted<string>;
}

/** The key given is not the one Apple hands out: pasted in part, or another file. */
class AppleKeyRefused extends Schema.TaggedError<AppleKeyRefused, { readonly brand: unique symbol }>()(
  'AppleKeyRefused',
  {},
) {}

/** The bytes of the PEM file Apple hands out, its newlines escaped or not, its first and last lines there or not. */
const pemBody = (pem: string) =>
  pipe(
    pem,
    Str.replaceAll(String.raw`\n`, ''),
    Str.replace(/-----(BEGIN|END) PRIVATE KEY-----/gu, ''),
    Str.replaceAll(/\s/gu, ''),
    Base64.decode,
  );

/** The team's key, ready to sign with. */
export const importAppleKey = Effect.fn('AppleClientSecret.importKey')(
  (privateKey: Redacted.Redacted<string>, keyId?: string) =>
    privateKey.pipe(
      Redacted.value,
      pemBody,
      Effect.fromResult,
      Effect.flatMap((der) => Jwk.importPkcs8(Redacted.make(der), 'ES256', { kid: keyId })),
      // Their own words could quote the key.
      Effect.mapError(() => AppleKeyRefused.make()),
    ),
);

/**
 * The client secret Sign in with Apple wants on the web: a JWT signed with the
 * team's key, which Apple accepts for up to six months. Signed here rather
 * than pasted in, so it never quietly expires.
 */
export const appleClientSecret = Effect.fn('AppleClientSecret.sign')(function* (key: AppleWebKey) {
  const signingKey = yield* importAppleKey(key.privateKey, key.keyId);
  const iat = Math.floor((yield* Clock.currentTimeMillis) / 1000);
  const claims = {
    iss: key.teamId,
    iat,
    exp: iat + LIFETIME_SECONDS,
    aud: 'https://appleid.apple.com',
    sub: key.serviceId,
  };
  const secret = yield* Jwt.sign(Jwt.RegisteredClaims, claims, signingKey).pipe(Effect.orDie);
  return Redacted.value(secret);
});
