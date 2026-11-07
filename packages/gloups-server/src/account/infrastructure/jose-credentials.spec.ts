import { describe, expect, it } from 'bun:test';
import { BunCrypto } from '@effect/platform-bun';
import { RECOVERY_ALPHABET, RECOVERY_CODE_LENGTH } from '@gloups/contracts';
import { Effect, Layer, Redacted } from 'effect';
import { Base64Url } from 'effect/encoding';
import { TestClock } from 'effect/testing';
import { Credentials } from '../application/credentials';
import { credentialsLayer } from './jose-credentials';

const SECRET = 'synthetic-credentials-secret-0123456789';
/** A moment before any token below has expired. */
const NOW_MS = 1_793_000_000_000;

/*
 * Written by the library this adapter replaced, so a phone holding one when the
 * server changes over stays signed in. They end in 2100, except EXPIRED.
 */
const ISSUED =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLXN5bnRoZXRpYyIsImlhdCI6MTc5MzAwMDAwMCwiZXhwIjo0MTAyNDQ0ODAwfQ.PwUw4zU8mlKOfxc0630ViCOzSU5_DEnkwIQUAlCfjbE';
const EXPIRED =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLXN5bnRoZXRpYyIsImlhdCI6MTc5MzAwMDAwMCwiZXhwIjoxNzkzMDAwOTAwfQ.Esu5Ibg7717SpMawP4qp7GiWXZQ79ktz-jO6sqOUNkI';
const NO_EXPIRY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLXN5bnRoZXRpYyIsImlhdCI6MTc5MzAwMDAwMH0.g6kHaBG5NdGghM2Xd1Kqs0NUOzMQjDhjXQR3SRDbQ58';
const NO_SUBJECT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpYXQiOjE3OTMwMDAwMDAsImV4cCI6NDEwMjQ0NDgwMH0.9B23YjIiVqHYGlCrLojzLndEg5ZaVHJvZbb0OM1pxWw';
const BLANK_SUBJECT =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIiLCJpYXQiOjE3OTMwMDAwMDAsImV4cCI6NDEwMjQ0NDgwMH0.JQLNhWJ15P7fvylyDHrO-nAkLXM5X2-2WPB5k_JmmH4';
const OTHER_SECRET =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLXN5bnRoZXRpYyIsImlhdCI6MTc5MzAwMDAwMCwiZXhwIjo0MTAyNDQ0ODAwfQ.qENV-fMVwH7wj-FFrLOwbSddwxn-Hp0AochncpVHVTw';
const OTHER_ALGORITHM =
  'eyJhbGciOiJIUzUxMiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyLXN5bnRoZXRpYyIsImlhdCI6MTc5MzAwMDAwMCwiZXhwIjo0MTAyNDQ0ODAwfQ.38ggXc16dasgAog2iPNZvunpbwFDAIBXLqF7wefhIKfmNNv-iOas9OmzTLD5kGwfRQDSG1THq1iRVqDZwDOBOg';

function segment(value: unknown) {
  return Base64Url.encode(JSON.stringify(value));
}

const UNSIGNED = `${segment({ alg: 'none', typ: 'JWT' })}.${segment({ sub: 'user-synthetic', exp: 4_102_444_800 })}.`;
const TAMPERED = `${ISSUED.slice(0, ISSUED.lastIndexOf('.'))}.${'A'.repeat(43)}`;

function decoded(token: string, part: number) {
  return JSON.parse(Buffer.from(token.split('.')[part] ?? '', 'base64url').toString());
}

const credentials = credentialsLayer({
  jwtSecret: Redacted.make(SECRET),
  accessTokenTtlSeconds: 900,
  refreshTtlDays: 60,
}).pipe(Layer.provide(Layer.mergeAll(BunCrypto.layerDigest, BunCrypto.layerMac, BunCrypto.layerSecureRandom)));

const run = <A>(use: (service: Credentials['Service']) => Effect.Effect<A>) =>
  Effect.runPromise(
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW_MS);
      return yield* use(yield* Credentials);
    }).pipe(Effect.provide(Layer.merge(credentials, TestClock.layer()))),
  );

describe('credentials', () => {
  it('accepts a token written before the change', async () => {
    expect(await run((service) => service.verifyAccessToken(ISSUED))).toBe('user-synthetic');
  });

  it('signs a token it accepts, in the shape the phone reads', async () => {
    const token = await run((service) => service.signAccessToken('user-1'));

    expect(decoded(token, 0)).toEqual({ alg: 'HS256', typ: 'JWT' });
    expect(decoded(token, 1)).toEqual({ sub: 'user-1', iat: NOW_MS / 1000, exp: NOW_MS / 1000 + 900 });
    expect(await run((service) => service.verifyAccessToken(token))).toBe('user-1');
  });

  it('stops accepting a token the moment it expires', async () => {
    const seen = await run((service) =>
      Effect.gen(function* () {
        const token = yield* service.signAccessToken('user-1');
        yield* TestClock.adjust('899 seconds');
        const before = yield* service.verifyAccessToken(token);
        yield* TestClock.adjust('1 second');
        return [before, yield* service.verifyAccessToken(token)];
      }),
    );

    expect(seen).toEqual(['user-1', null]);
  });

  it('stops accepting a token written before the change when it expires', async () => {
    const seen = await run((service) =>
      TestClock.adjust('15 minutes').pipe(Effect.andThen(service.verifyAccessToken(EXPIRED))),
    );

    expect(seen).toBeNull();
  });

  it.each([
    ['without an expiry', NO_EXPIRY],
    ['without a subject', NO_SUBJECT],
    ['with a blank subject', BLANK_SUBJECT],
    ['signed with another secret', OTHER_SECRET],
    ['signed with another algorithm', OTHER_ALGORITHM],
    ['unsigned', UNSIGNED],
    ['tampered with', TAMPERED],
    ['that is not a token', 'not-a-token'],
  ])('proves nothing with a token %s', async (_, token) => {
    expect(await run((service) => service.verifyAccessToken(token))).toBeNull();
  });

  it('hashes a secret as lowercase SHA-256 hex, so stored hashes keep matching', async () => {
    expect(await run((service) => service.hash('un secret'))).toBe(
      '95e76f75a1ab26969aa2be56e09321eec6953e76c6a5c77b61c878bae95fcf2a',
    );
  });

  it('draws a different 48-byte refresh token each time', async () => {
    const [first, second] = await run((service) =>
      Effect.all([service.newRefreshToken, service.newRefreshToken]),
    );

    expect(first).toMatch(/^[\w-]{64}$/);
    expect(first).not.toBe(second);
  });

  it('draws recovery codes from the alphabet people can read back', async () => {
    const code = await run((service) => service.newRecoveryCode);

    expect(code).toMatch(new RegExp(`^[${RECOVERY_ALPHABET}]{${RECOVERY_CODE_LENGTH}}$`));
  });
});
