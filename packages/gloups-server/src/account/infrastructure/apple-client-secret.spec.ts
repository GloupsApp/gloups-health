import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, Option, Redacted, Schema, String as Str } from 'effect';
import { TestClock } from 'effect/testing';
import { appleClientSecret, pemBody } from './apple-client-secret';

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
      }).pipe(Effect.provide(TestClock.layer()));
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

  it('reads a key whose newlines were escaped to fit one environment line', () =>
    Effect.gen(function* () {
      const { pem } = yield* syntheticKey;

      expect(pemBody(Str.replaceAll(pem, '\n', String.raw`\n`))).toEqual(pemBody(pem));
    }).pipe(Effect.runPromise));
});
