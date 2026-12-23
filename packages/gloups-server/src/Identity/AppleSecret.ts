import { Clock, Effect, pipe, Redacted, Schema, String as Str } from 'effect';


/** Apple refuses a client secret meant to last longer than six months. */
const LIFETIME_SECONDS = 180 * 86_400;

export interface AppleWebKey {
  readonly serviceId: string;
  readonly teamId: string;
  readonly keyId: string;
  readonly privateKey: Redacted.Redacted<string>;
}

const Part = Schema.fromJsonString(Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Finite])));

const base64url = (bytes: ArrayBuffer | Uint8Array) => Buffer.from(bytes as ArrayBuffer).toString('base64url');

/** The PKCS #8 key Apple hands out, as a PEM file or with its newlines escaped, as bytes. */
export function pemBody(pem: string) {
  const body = pipe(
    pem,
    Str.replaceAll(String.raw`\n`, '\n'),
    Str.replace(/-----(BEGIN|END) PRIVATE KEY-----/gu, ''),
    Str.replaceAll(/\s/gu, ''),
  );
  return Buffer.from(body, 'base64');
}

/** The key given is not the one Apple hands out: pasted in part, or another file. */
export class AppleKeyRefused extends Schema.TaggedError<AppleKeyRefused, { readonly brand: unique symbol }>()(
  'AppleKeyRefused',
  {},
) {}

/** The team's key, ready to sign with. */
export const importAppleKey = Effect.fn('AppleClientSecret.importKey')((privateKey: Redacted.Redacted<string>) =>
  Effect.tryPromise({
    try: () =>
      crypto.subtle.importKey(
        'pkcs8',
        privateKey.pipe(Redacted.value, pemBody),
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['sign'],
      ),
    catch: () => AppleKeyRefused.make(),
  }),
);

/**
 * The client secret Sign in with Apple wants on the web: a JWT signed with the
 * team's key, which Apple accepts for up to six months. Signed here rather
 * than pasted in, so it never quietly expires.
 */
export const appleClientSecret = Effect.fn('AppleClientSecret.sign')(function* (key: AppleWebKey) {
  const issuedAt = Math.floor((yield* Clock.currentTimeMillis) / 1000);
  const header = { alg: 'ES256', kid: key.keyId };
  const claims = {
    iss: key.teamId,
    iat: issuedAt,
    exp: issuedAt + LIFETIME_SECONDS,
    aud: 'https://appleid.apple.com',
    sub: key.serviceId,
  };
  const headerJson = yield* Schema.encodeEffect(Part)(header).pipe(Effect.orDie);
  const claimsJson = yield* Schema.encodeEffect(Part)(claims).pipe(Effect.orDie);
  const signingInput = `${base64url(Buffer.from(headerJson))}.${base64url(Buffer.from(claimsJson))}`;
  const cryptoKey = yield* importAppleKey(key.privateKey);
  const signature = yield* Effect.promise(() =>
    crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, cryptoKey, new TextEncoder().encode(signingInput)),
  );
  return `${signingInput}.${base64url(signature)}`;
});
