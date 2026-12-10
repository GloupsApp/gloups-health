import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { Effect } from 'effect';
import { SecureRandom } from 'effect/crypto';
import { connect } from 'node:net';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';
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

  beforeAll(async () => {
    api = await startTestApi(undefined, { NODE_ENV: 'development' });
    base = api.url;
    token = (await signInAs(base, SecureRandom.uuidV4Unsafe())).body.accessToken;
  });

  afterAll(() => api.close());

  function send(path: string, init: RequestInit = {}, authenticated = true, on = { url: base, token }) {
    const headers = new Headers(init.headers);
    if (authenticated) headers.set('authorization', `Bearer ${on.token}`);
    return fetch(`${on.url}${path}`, { ...init, headers });
  }

  /** The request line exactly as written: fetch would tidy the slashes away. */
  function sendRaw(target: string) {
    const { hostname, port } = new URL(base);
    return Effect.runPromise(
      Effect.callback<string, Error>((resume) => {
        let answer = '';
        const socket = connect(Number(port), hostname, () => {
          socket.write(`GET ${target} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`);
        });
        socket.on('data', (chunk) => {
          answer += String(chunk);
        });
        socket.on('end', () => resume(Effect.succeed(answer)));
        socket.on('error', (error) => resume(Effect.fail(error)));
      }),
    );
  }

  const json = { 'content-type': 'application/json' };
  const badRequest = { statusCode: 400, message: 'invalid_body', error: 'Bad Request' };

  it('answers without a token with the exact 401 body', async () => {
    const response = await send('/favorites', {}, false);
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      statusCode: 401,
      message: 'missing_access_token',
      error: 'Unauthorized',
    });
  });

  it('needs the Bearer scheme written exactly', async () => {
    const response = await send(
      '/favorites',
      { headers: { authorization: `bearer ${token}` } },
      false,
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ message: 'missing_access_token' });
  });

  it('reads a malformed body before it looks at the token', async () => {
    const response = await send('/favorites', { method: 'POST', headers: json, body: '{' }, false);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(badRequest);
  });

  it('refuses a JSON body that is not an object', async () => {
    const response = await send('/favorites', { method: 'POST', headers: json, body: '3' });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(badRequest);
  });

  it('checks the token before the shape of the body', async () => {
    const response = await send('/favorites', { method: 'POST', headers: json, body: '{}' }, false);
    expect(response.status).toBe(401);
  });

  it('answers a body of the wrong shape with invalid_body', async () => {
    const response = await send('/favorites', { method: 'POST', headers: json, body: '{}' });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(badRequest);
  });

  it('refuses null where a field may only be left out', async () => {
    const response = await send('/favorites', {
      method: 'POST',
      headers: json,
      body: JSON.stringify({ mealId: 'gone', itemId: null }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(badRequest);
  });

  it('lets a repeat go without a body, or with one it cannot read', async () => {
    for (const init of [{}, { headers: json, body: '{"requestId":"short"}' }]) {
      const response = await send('/meals/gone/repeat', { method: 'POST', ...init });
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ message: 'meal_not_found' });
    }
  });

  it('treats a body that is not JSON as missing', async () => {
    const response = await send('/favorites', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: JSON.stringify({ mealId: 'gone' }),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(badRequest);
  });

  it('treats a body without a content type as missing', async () => {
    const response = await send('/favorites', {
      method: 'POST',
      body: new TextEncoder().encode(JSON.stringify({ mealId: 'gone' })),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(badRequest);
  });

  for (const [encoding, compress] of [
    ['gzip', gzipSync],
    ['br', brotliCompressSync],
    ['deflate', deflateSync],
  ] as const) {
    it(`reads a ${encoding} body`, async () => {
      const response = await send('/favorites', {
        method: 'POST',
        headers: { ...json, 'content-encoding': encoding },
        body: compress(JSON.stringify({ mealId: 'gone' })),
      });
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({
        statusCode: 404,
        message: 'meal_not_found',
        error: 'Not Found',
      });
    });
  }

  it('refuses an encoding it cannot read', async () => {
    const response = await send('/favorites', {
      method: 'POST',
      headers: { ...json, 'content-encoding': 'zstd' },
      body: '{}',
    });
    expect(response.status).toBe(415);
    expect(await response.json()).toEqual({
      statusCode: 415,
      message: 'unsupported content encoding "zstd"',
    });
  });

  it('refuses a corrupt compressed body', async () => {
    const response = await send('/favorites', {
      method: 'POST',
      headers: { ...json, 'content-encoding': 'gzip' },
      body: 'not gzip',
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual(badRequest);
  });

  it('refuses a body over the limit, compressed or not', async () => {
    const large = JSON.stringify({ mealId: 'x'.repeat(9 * 1024 * 1024) });
    const tooLarge = { statusCode: 413, message: 'request entity too large' };

    const plain = await send('/favorites', { method: 'POST', headers: json, body: large });
    expect(plain.status).toBe(413);
    expect(await plain.json()).toEqual(tooLarge);

    const zipped = await send('/favorites', {
      method: 'POST',
      headers: { ...json, 'content-encoding': 'gzip' },
      body: gzipSync(large),
    });
    expect(zipped.status).toBe(413);
    expect(await zipped.json()).toEqual(tooLarge);
  });

  it('answers a missing favourite with its code', async () => {
    const response = await send('/favorites/gone', { method: 'DELETE' });
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      statusCode: 404,
      message: 'favorite_not_found',
      error: 'Not Found',
    });
  });

  it('answers an unknown route in the same shape', async () => {
    const response = await send('/nowhere/at-all');
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      statusCode: 404,
      message: 'Cannot GET /nowhere/at-all',
      error: 'Not Found',
    });
  });

  it.each([
    ['//', '//'],
    ['///', '///'],
    ['//?a=1', '//'],
    ['//x/y', '//x/y'],
  ])('answers %s as an unknown route, though no URL reads from it', async (target, path) => {
    const answer = await sendRaw(target);

    expect(answer).toStartWith('HTTP/1.1 404');
    expect(answer).toContain(`"message":"Cannot GET ${path}"`);
  });

  it('takes the first value of a repeated query', async () => {
    const response = await send('/foods?q=ab&q=cd');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  it('counts requests and reports what is left', async () => {
    const response = await send('/favorites');
    expect(response.status).toBe(200);
    expect(response.headers.get('x-ratelimit-limit-short')).toBe('60');
    expect(response.headers.get('x-ratelimit-limit-long')).toBe('600');
    expect(Number(response.headers.get('x-ratelimit-remaining-short'))).toBeLessThan(60);
    expect(response.headers.get('x-ratelimit-reset-short')).not.toBeNull();
  });

  it('reports the limit on a failed request too', async () => {
    const response = await send('/favorites/gone', { method: 'DELETE' });
    expect(response.status).toBe(404);
    expect(response.headers.get('x-ratelimit-limit-short')).toBe('60');
  });

  it('does not count a request without a token', async () => {
    const response = await send('/favorites', {}, false);
    expect(response.status).toBe(401);
    expect(response.headers.get('x-ratelimit-limit-short')).toBeNull();
  });

  /**
   * Runs on an API of its own: the limits count per address, and every test
   * here calls from the same one, so spending them on the shared API would
   * throttle the scenarios that come after.
   */
  async function onOwnApi(use: (on: { url: string; token: string }) => Promise<void>) {
    const own = await startTestApi(undefined, { NODE_ENV: 'development' });
    try {
      await use({ url: own.url, token: (await signInAs(own.url, SecureRandom.uuidV4Unsafe())).body.accessToken });
    } finally {
      await own.close();
    }
  }

  async function exhaustFoods(on: { url: string; token: string }) {
    let last = await send('/foods', {}, true, on);
    for (let hit = 0; hit < 60 && last.status !== 429; hit += 1) last = await send('/foods', {}, true, on);
    return last;
  }

  it('holds a route at its limit with the exact 429', async () => {
    await onOwnApi(async (on) => {
      const last = await exhaustFoods(on);
      expect(last.status).toBe(429);
      expect(await last.json()).toEqual({
        statusCode: 429,
        message: 'ThrottlerException: Too Many Requests',
      });
      expect(Number(last.headers.get('retry-after-short'))).toBeGreaterThan(0);
    });
  });

  it('counts each route on its own', async () => {
    await onOwnApi(async (on) => {
      expect((await exhaustFoods(on)).status).toBe(429);
      const response = await send('/favorites', {}, true, on);
      expect(response.status).toBe(200);
    });
  });
});

describe('the billing webhook', () => {
  let api: TestApi;

  beforeAll(async () => {
    api = await startTestApi(undefined, { REVENUECAT_WEBHOOK_SECRET: 'synthetic-webhook-secret' });
  });

  afterAll(() => api.close());

  function post(authorization: string | undefined, body: string) {
    return fetch(`${api.url}/billing/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(authorization === undefined ? {} : { authorization }),
      },
      body,
    });
  }

  it('tells a stranger nothing about the shape of the body', async () => {
    const response = await post('wrong', '{}');
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ message: 'invalid_signature' });
  });

  it('reads the shape once the signature holds', async () => {
    const response = await post('synthetic-webhook-secret', '{}');
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ message: 'invalid_body' });
  });
});
