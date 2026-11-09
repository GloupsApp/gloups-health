import { describe, expect, it } from 'bun:test';
import { Effect, Redacted } from 'effect';
import { TestClock } from 'effect/testing';
import { appleClientSecret, pemBody } from './apple-client-secret';

async function syntheticKey() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const pkcs8 = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64');
  const pem = `-----BEGIN PRIVATE KEY-----\n${pkcs8.match(/.{1,64}/gu)?.join('\n')}\n-----END PRIVATE KEY-----`;
  return { pem, publicKey: pair.publicKey };
}

const decode = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

describe('the Apple client secret', () => {
  it('is an ES256 JWT for the Services ID, from the team, valid six months at most', async () => {
    const { pem, publicKey } = await syntheticKey();
    const key = { serviceId: 'app.gloups.web', teamId: 'TEAM123456', keyId: 'KEY1234567', privateKey: Redacted.make(pem) };

    const secret = await Effect.runPromise(
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.UTC(2026, 10, 9));
        return yield* appleClientSecret(key);
      }).pipe(Effect.provide(TestClock.layer())),
    );
    const [header = '', claims = '', signature = ''] = secret.split('.');

    expect(decode(header)).toEqual({ alg: 'ES256', kid: 'KEY1234567' });
    expect(decode(claims)).toMatchObject({ iss: 'TEAM123456', sub: 'app.gloups.web', aud: 'https://appleid.apple.com' });
    expect(decode(claims).exp - decode(claims).iat).toBeLessThanOrEqual(15_777_000);
    const valid = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      publicKey,
      Buffer.from(signature, 'base64url'),
      new TextEncoder().encode(`${header}.${claims}`),
    );
    expect(valid).toBe(true);
  });

  it('reads a key whose newlines were escaped to fit one environment line', async () => {
    const { pem } = await syntheticKey();

    expect(pemBody(pem.replaceAll('\n', String.raw`\n`))).toEqual(pemBody(pem));
  });
});
