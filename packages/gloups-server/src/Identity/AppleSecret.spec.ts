import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, Layer, Option, pipe, Redacted, Schema, String as Str } from 'effect';
import { SecureRandom, Signature } from 'effect/crypto';
import { TestClock } from 'effect/testing';
import { appleClientSecret, importAppleKey } from './AppleSecret.ts';

const syntheticKey = Effect.gen(function* () {
  const pair = yield* Effect.promise(() =>
    crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']),
  );
  const exported = yield* Effect.promise(() => crypto.subtle.exportKey('pkcs8', pair.privateKey));
  const pkcs8 = Buffer.from(exported).toString('base64');
  const lines = Str.match(pkcs8, /.{1,64}/gu).pipe(
    Option.map((found) => Arr.join(found, '\n')),
    Option.getOrUndefined,
  );
  const pem = `-----BEGIN PRIVATE KEY-----\n${lines}\n-----END PRIVATE KEY-----`;
  return { pem, publicKey: pair.publicKey };
});

const text = (part: string) => Buffer.from(part, 'base64url').toString('utf8');
const decode = (part: string) => Schema.decodeEffect(Schema.fromJsonString(Schema.Unknown))(text(part));
const lifetime = (part: string) =>
  Schema.decodeEffect(Schema.fromJsonString(Schema.Struct({ iat: Schema.Finite, exp: Schema.Finite })))(text(part));

describe('the Apple client secret', () => {
  it('is an ES256 JWT for the Services ID, from the team, valid six months at most', () =>
    Effect.gen(function* () {
      const { pem, publicKey } = yield* syntheticKey;
      const key = {
        serviceId: 'app.gloups.web',
        teamId: 'TEAM123456',
        keyId: 'KEY1234567',
        privateKey: Redacted.make(pem),
      };

      const secret = yield* Effect.gen(function* () {
        yield* TestClock.setTime(Date.UTC(2026, 10, 9));
        return yield* appleClientSecret(key);
      }).pipe(Effect.provide([TestClock.layer(), Signature.layerWebCrypto.pipe(Layer.provideMerge(SecureRandom.layerWebCrypto))]));
      const [header, claims = '', signature = ''] = Str.split(secret, '.');
      const decodedHeader = yield* decode(header);
      const decodedClaims = yield* decode(claims);
      const { iat, exp } = yield* lifetime(claims);

      expect(decodedHeader).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
      expect(decodedClaims).toMatchObject({ iss: 'TEAM123456', sub: 'app.gloups.web', aud: 'https://appleid.apple.com' });
      expect(exp - iat).toBeLessThanOrEqual(15_777_000);
      const valid = yield* Effect.promise(() =>
        crypto.subtle.verify(
          { name: 'ECDSA', hash: 'SHA-256' },
          publicKey,
          Buffer.from(signature, 'base64url'),
          new TextEncoder().encode(`${header}.${claims}`),
        ),
      );
      expect(valid).toBe(true);
    }).pipe(Effect.runPromise));

  it('is signed with a key however it was pasted, and with no other', () =>
    Effect.gen(function* () {
      const { pem } = yield* syntheticKey;
      for (const given of [Str.replaceAll(pem, '\n', String.raw`\n`), `${pem}\n`, Str.replaceAll(pem, /-----.*-----/gu, '')]) {
        const key = yield* importAppleKey(Redacted.make(given), 'KEY1234567');
        expect(key.kid).toBe('KEY1234567');
      }
      const refused = yield* pipe(pem, Str.takeLeft(80), Redacted.make, importAppleKey, Effect.flip);
      expect(refused._tag).toBe('AppleKeyRefused');
    }).pipe(Effect.runPromise));
});
