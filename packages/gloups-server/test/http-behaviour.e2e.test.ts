import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { Effect, String as Str } from 'effect';
import {
  FetchHttpClient,
  HttpBody,
  HttpClient,
  HttpClientRequest,
  type HttpClientResponse,
  type HttpMethod,
} from 'effect/http';
import { SecureRandom } from 'effect/crypto';
import { connect } from 'node:net';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';
import { toJson } from '../src/shared/domain/json';
import { signInAs } from './sign-in';
import { startTestApi, type TestApi } from './test-api';

/**
 * What every route owes the app, whichever way it is declared: status codes,
 * error bodies, compressed requests and the order of the checks. Pinned on
 * `/favorites`, which takes a body, a parameter, a query and every status.
 */
describe('HTTP behaviour', () => {
  let api: TestApi;
  let base: string;
  let token: string;

  beforeAll(() =>
    Effect.runPromise(
      Effect.gen(function* () {
        api = yield* Effect.promise(() => startTestApi(undefined, { NODE_ENV: 'development' }));
        base = api.url;
        const signIn = yield* Effect.promise(() => signInAs(base, SecureRandom.uuidV4Unsafe()));
        token = signIn.body.accessToken;
      }),
    ),
  );

  afterAll(() => api.close());

  interface Init {
    readonly method?: HttpMethod.HttpMethod;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string | Uint8Array;
  }

  // The body goes out as given, so fetch types it as it would: a string as
  // text, bytes as nothing at all. The headers come after it, since setting a
  // body drops the content type it does not carry.
  function send(path: string, init: Init = {}, authenticated = true, on = { url: base, token }) {
    let request = HttpClientRequest.make(init.method ?? 'GET')(`${on.url}${path}`);
    if (init.body !== undefined) request = HttpClientRequest.setBody(request, HttpBody.raw(init.body));
    request = HttpClientRequest.setHeaders(request, init.headers ?? {});
    if (authenticated) request = HttpClientRequest.setHeader(request, 'authorization', `Bearer ${on.token}`);
    return HttpClient.execute(request).pipe(Effect.provide(FetchHttpClient.layer));
  }

  /** A header as fetch reads it: null when the answer leaves it out. */
  const header = (response: HttpClientResponse.HttpClientResponse, name: string) => response.headers[name] ?? null;

  /** The request line exactly as written: fetch would tidy the slashes away. */
  function sendRaw(target: string) {
    const { hostname, port } = new URL(base);
    return Effect.callback<string, Error>((resume) => {
      let answer = '';
      const socket = connect(Number(port), hostname, () => {
        socket.write(`GET ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`);
      });
      socket.on('data', (chunk) => {
        answer += String(chunk);
      });
      socket.on('end', () => resume(Effect.succeed(answer)));
      socket.on('error', (error) => resume(Effect.fail(error)));
    });
  }

  const json = { 'content-type': 'application/json' };
  const badRequest = { statusCode: 400, message: 'invalid_body', error: 'Bad Request' };

  it('answers without a token with the exact 401 body', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/favorites', {}, false);
        expect(response.status).toBe(401);
        const responseBody = yield* response.json;
        expect(responseBody).toEqual({
          statusCode: 401,
          message: 'missing_access_token',
          error: 'Unauthorized',
        });
      }),
    ));

  it('needs the Bearer scheme written exactly', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/favorites', { headers: { authorization: `bearer ${token}` } }, false);
        expect(response.status).toBe(401);
        const responseBody = yield* response.json;
        expect(responseBody).toMatchObject({ message: 'missing_access_token' });
      }),
    ));

  it('reads a malformed body before it looks at the token', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/favorites', { method: 'POST', headers: json, body: '{' }, false);
        expect(response.status).toBe(400);
        const responseBody = yield* response.json;
        expect(responseBody).toEqual(badRequest);
      }),
    ));

  it('refuses a JSON body that is not an object', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/favorites', { method: 'POST', headers: json, body: '3' });
        expect(response.status).toBe(400);
        const responseBody = yield* response.json;
        expect(responseBody).toEqual(badRequest);
      }),
    ));

  it('checks the token before the shape of the body', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/favorites', { method: 'POST', headers: json, body: '{}' }, false);
        expect(response.status).toBe(401);
      }),
    ));

  it('answers a body of the wrong shape with invalid_body', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/favorites', { method: 'POST', headers: json, body: '{}' });
        expect(response.status).toBe(400);
        const responseBody = yield* response.json;
        expect(responseBody).toEqual(badRequest);
      }),
    ));

  it('refuses null where a field may only be left out', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const body = yield* toJson({ mealId: 'gone', itemId: null });
        const response = yield* send('/favorites', { method: 'POST', headers: json, body });
        expect(response.status).toBe(400);
        const responseBody = yield* response.json;
        expect(responseBody).toEqual(badRequest);
      }),
    ));

  it('lets a repeat go without a body, or with one it cannot read', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        for (const init of [{}, { headers: json, body: '{"requestId":"short"}' }]) {
          const response = yield* send('/meals/gone/repeat', { method: 'POST', ...init });
          expect(response.status).toBe(404);
          const responseBody = yield* response.json;
          expect(responseBody).toMatchObject({ message: 'meal_not_found' });
        }
      }),
    ));

  it('treats a body that is not JSON as missing', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const body = yield* toJson({ mealId: 'gone' });
        const response = yield* send('/favorites', { method: 'POST', headers: { 'content-type': 'text/plain' }, body });
        expect(response.status).toBe(400);
        const responseBody = yield* response.json;
        expect(responseBody).toEqual(badRequest);
      }),
    ));

  it('treats a body without a content type as missing', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const body = yield* toJson({ mealId: 'gone' });
        const response = yield* send('/favorites', { method: 'POST', body: new TextEncoder().encode(body) });
        expect(response.status).toBe(400);
        const responseBody = yield* response.json;
        expect(responseBody).toEqual(badRequest);
      }),
    ));

  for (const [encoding, compress] of [
    ['gzip', gzipSync],
    ['br', brotliCompressSync],
    ['deflate', deflateSync],
  ] as const) {
    it(`reads a ${encoding} body`, () =>
      Effect.runPromise(
        Effect.gen(function* () {
          const body = yield* toJson({ mealId: 'gone' });
          const response = yield* send('/favorites', {
            method: 'POST',
            headers: { ...json, 'content-encoding': encoding },
            body: compress(body),
          });
          expect(response.status).toBe(404);
          const responseBody = yield* response.json;
          expect(responseBody).toEqual({
            statusCode: 404,
            message: 'meal_not_found',
            error: 'Not Found',
          });
        }),
      ));
  }

  it('refuses an encoding it cannot read', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/favorites', {
          method: 'POST',
          headers: { ...json, 'content-encoding': 'zstd' },
          body: '{}',
        });
        expect(response.status).toBe(415);
        const responseBody = yield* response.json;
        expect(responseBody).toEqual({
          statusCode: 415,
          message: 'unsupported content encoding "zstd"',
        });
      }),
    ));

  it('refuses a corrupt compressed body', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/favorites', {
          method: 'POST',
          headers: { ...json, 'content-encoding': 'gzip' },
          body: 'not gzip',
        });
        expect(response.status).toBe(400);
        const responseBody = yield* response.json;
        expect(responseBody).toEqual(badRequest);
      }),
    ));

  it('refuses a body over the limit, compressed or not', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const large = yield* toJson({ mealId: Str.repeat('x', 9 * 1024 * 1024) });
        const tooLarge = { statusCode: 413, message: 'request entity too large' };

        const plain = yield* send('/favorites', { method: 'POST', headers: json, body: large });
        expect(plain.status).toBe(413);
        const plainBody = yield* plain.json;
        expect(plainBody).toEqual(tooLarge);

        const zipped = yield* send('/favorites', {
          method: 'POST',
          headers: { ...json, 'content-encoding': 'gzip' },
          body: gzipSync(large),
        });
        expect(zipped.status).toBe(413);
        const zippedBody = yield* zipped.json;
        expect(zippedBody).toEqual(tooLarge);
      }),
    ));

  it('answers a missing favourite with its code', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/favorites/gone', { method: 'DELETE' });
        expect(response.status).toBe(404);
        const responseBody = yield* response.json;
        expect(responseBody).toEqual({
          statusCode: 404,
          message: 'favorite_not_found',
          error: 'Not Found',
        });
      }),
    ));

  it('answers an unknown route in the same shape', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/nowhere/at-all');
        expect(response.status).toBe(404);
        const responseBody = yield* response.json;
        expect(responseBody).toEqual({
          statusCode: 404,
          message: 'Cannot GET /nowhere/at-all',
          error: 'Not Found',
        });
      }),
    ));

  it.each([
    ['//', '//'],
    ['///', '///'],
    ['//?a=1', '//'],
    ['//x/y', '//x/y'],
  ])('answers %s as an unknown route, though no URL reads from it', (target, path) =>
    Effect.runPromise(
      Effect.gen(function* () {
        const answer = yield* sendRaw(target);

        expect(answer).toStartWith('HTTP/1.1 404');
        expect(answer).toContain(`"message":"Cannot GET ${path}"`);
      }),
    ),
  );

  it('takes the first value of a repeated query', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/foods?q=ab&q=cd');
        expect(response.status).toBe(200);
        const responseBody = yield* response.json;
        expect(responseBody).toEqual([]);
      }),
    ));

  it('counts requests and reports what is left', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/favorites');
        expect(response.status).toBe(200);
        expect(header(response, 'x-ratelimit-limit-short')).toBe('60');
        expect(header(response, 'x-ratelimit-limit-long')).toBe('600');
        expect(Number(header(response, 'x-ratelimit-remaining-short'))).toBeLessThan(60);
        expect(header(response, 'x-ratelimit-reset-short')).not.toBeNull();
      }),
    ));

  it('reports the limit on a failed request too', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/favorites/gone', { method: 'DELETE' });
        expect(response.status).toBe(404);
        expect(header(response, 'x-ratelimit-limit-short')).toBe('60');
      }),
    ));

  it('does not count a request without a token', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* send('/favorites', {}, false);
        expect(response.status).toBe(401);
        expect(header(response, 'x-ratelimit-limit-short')).toBeNull();
      }),
    ));

  /**
   * Runs on an API of its own: the limits count per address, and every test
   * here calls from the same one, so spending them on the shared API would
   * throttle the scenarios that come after.
   */
  const onOwnApi = <A, E>(use: (on: { url: string; token: string }) => Effect.Effect<A, E>) =>
    Effect.acquireUseRelease(
      Effect.promise(() => startTestApi(undefined, { NODE_ENV: 'development' })),
      (own) =>
        Effect.gen(function* () {
          const signIn = yield* Effect.promise(() => signInAs(own.url, SecureRandom.uuidV4Unsafe()));
          return yield* use({ url: own.url, token: signIn.body.accessToken });
        }),
      (own) => Effect.promise(() => own.close()),
    );

  const exhaustFoods = Effect.fnUntraced(function* (on: { url: string; token: string }) {
    let last = yield* send('/foods', {}, true, on);
    for (let hit = 0; hit < 60 && last.status !== 429; hit += 1) last = yield* send('/foods', {}, true, on);
    return last;
  });

  it('holds a route at its limit with the exact 429', () =>
    Effect.runPromise(
      onOwnApi((on) =>
        Effect.gen(function* () {
          const last = yield* exhaustFoods(on);
          expect(last.status).toBe(429);
          const lastBody = yield* last.json;
          expect(lastBody).toEqual({
            statusCode: 429,
            message: 'ThrottlerException: Too Many Requests',
          });
          expect(Number(header(last, 'retry-after-short'))).toBeGreaterThan(0);
        }),
      ),
    ));

  it('counts each route on its own', () =>
    Effect.runPromise(
      onOwnApi((on) =>
        Effect.gen(function* () {
          const last = yield* exhaustFoods(on);
          expect(last.status).toBe(429);
          const response = yield* send('/favorites', {}, true, on);
          expect(response.status).toBe(200);
        }),
      ),
    ));
});

describe('the billing webhook', () => {
  let api: TestApi;

  beforeAll(() =>
    Effect.runPromise(
      Effect.gen(function* () {
        api = yield* Effect.promise(() =>
          startTestApi(undefined, { REVENUECAT_WEBHOOK_SECRET: 'synthetic-webhook-secret' }),
        );
      }),
    ),
  );

  afterAll(() => api.close());

  function post(authorization: string | undefined, body: string) {
    return HttpClient.execute(
      HttpClientRequest.post(`${api.url}/billing/webhook`).pipe(
        HttpClientRequest.setBody(HttpBody.raw(body)),
        HttpClientRequest.setHeaders({
          'content-type': 'application/json',
          ...(authorization === undefined ? {} : { authorization }),
        }),
      ),
    ).pipe(Effect.provide(FetchHttpClient.layer));
  }

  it('tells a stranger nothing about the shape of the body', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* post('wrong', '{}');
        expect(response.status).toBe(401);
        const responseBody = yield* response.json;
        expect(responseBody).toMatchObject({ message: 'invalid_signature' });
      }),
    ));

  it('reads the shape once the signature holds', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const response = yield* post('synthetic-webhook-secret', '{}');
        expect(response.status).toBe(400);
        const responseBody = yield* response.json;
        expect(responseBody).toMatchObject({ message: 'invalid_body' });
      }),
    ));
});
