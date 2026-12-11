import { describe, expect, it } from 'bun:test';
import { Effect } from 'effect';
import { MAX_BUCKETS, RateLimiter, type Throttle } from './rate-limit';

const NOW = 1_000_000;
const ROUTE = 'GET /things';
const ADDRESS = '203.0.113.1';
const twoPerSecond: Throttle = { short: { ttl: 1_000, limit: 2 } };

function ask(
  limiter: RateLimiter,
  now: number,
  options: { route?: string; ip?: string; userId?: string; throttle?: Throttle } = {},
) {
  const headers: Record<string, string> = {};
  const allowed = limiter.check(
    now,
    options.route ?? ROUTE,
    options.ip ?? ADDRESS,
    options.userId,
    headers,
    'throttle' in options ? options.throttle : twoPerSecond,
  );
  return { allowed, headers };
}

describe('the rate limiter', () => {
  it('reports what is left of both windows', () => {
    const { allowed, headers } = ask(new RateLimiter(), NOW);

    expect(allowed).toBe(true);
    expect(headers).toEqual({
      'x-ratelimit-limit-short': '2',
      'x-ratelimit-remaining-short': '1',
      'x-ratelimit-reset-short': '1',
      'x-ratelimit-limit-long': '600',
      'x-ratelimit-remaining-long': '599',
      'x-ratelimit-reset-long': '3600',
    });
  });

  it('falls back to the defaults for a route with no limits of its own', () => {
    const { headers } = ask(new RateLimiter(), NOW, { throttle: undefined });

    expect(headers['x-ratelimit-limit-short']).toBe('60');
  });

  it('refuses the request over the limit, and says when to come back', () => {
    const limiter = new RateLimiter();
    ask(limiter, NOW);
    ask(limiter, NOW);

    const { allowed, headers } = ask(limiter, NOW + 100);

    expect(allowed).toBe(false);
    expect(headers).toEqual({ 'retry-after-short': '1' });
  });

  it('keeps refusing until the block ends, then starts afresh', () => {
    const limiter = new RateLimiter();
    ask(limiter, NOW);
    ask(limiter, NOW);
    ask(limiter, NOW);

    expect(ask(limiter, NOW + 999).allowed).toBe(false);

    const reopened = ask(limiter, NOW + 1_000);
    expect(reopened.allowed).toBe(true);
    expect(reopened.headers['x-ratelimit-remaining-short']).toBe('1');
  });

  it('lets a request through once an older one has aged out of the window', () => {
    const limiter = new RateLimiter();
    ask(limiter, NOW);
    ask(limiter, NOW + 600);

    const { allowed, headers } = ask(limiter, NOW + 1_000);

    expect(allowed).toBe(true);
    expect(headers['x-ratelimit-remaining-short']).toBe('0');
  });

  it('keeps addresses and routes apart', () => {
    const limiter = new RateLimiter();
    ask(limiter, NOW);
    ask(limiter, NOW);

    expect(ask(limiter, NOW).allowed).toBe(false);
    expect(ask(limiter, NOW, { ip: '203.0.113.2' }).allowed).toBe(true);
    expect(ask(limiter, NOW, { route: 'GET /others' }).allowed).toBe(true);
  });

  it('follows a person across addresses on a route that counts by person', () => {
    const limiter = new RateLimiter();
    const throttle: Throttle = { long: { ttl: 3_600_000, limit: 1, byUser: true } };

    expect(ask(limiter, NOW, { throttle, userId: 'user-1' }).allowed).toBe(true);
    expect(ask(limiter, NOW, { throttle, userId: 'user-1', ip: '203.0.113.2' }).allowed).toBe(false);
    expect(ask(limiter, NOW, { throttle, userId: 'user-2', ip: '203.0.113.2' }).allowed).toBe(true);
  });

  it('rejects immediately when the shared edge limiter denies the request', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const seen: { key: string; maxPerMinute: number }[] = [];
        const limiter = new RateLimiter((key, maxPerMinute) => {
          seen.push({ key, maxPerMinute });
          return Effect.succeed(false);
        });
        const headers: Record<string, string> = {};

        const allowed = yield* limiter.checkAsync(NOW, 'POST /api/auth/sign-in/email', '203.0.113.1', undefined, headers, {
          short: { ttl: 60_000, limit: 5 },
        });

        expect(allowed).toBe(false);
        expect(headers['retry-after-short']).toBe('60');
        expect(seen).toEqual([{ key: 'POST /api/auth/sign-in/email 203.0.113.1', maxPerMinute: 5 }]);
      }),
    ));

  it('counts locally too when the edge lets the request through', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const limiter = new RateLimiter(() => Effect.succeed(true));
        const asked = () => {
          const headers: Record<string, string> = {};
          return limiter
            .checkAsync(NOW, ROUTE, ADDRESS, undefined, headers, twoPerSecond)
            .pipe(Effect.map((allowed) => ({ allowed, headers })));
        };

        const first = yield* asked();
        expect(first.allowed).toBe(true);
        const second = yield* asked();
        expect(second.headers['x-ratelimit-remaining-short']).toBe('0');
        const third = yield* asked();
        expect(third).toEqual({ allowed: false, headers: { 'retry-after-short': '1' } });
      }),
    ));

  it('keys the edge by person on a route that counts by person', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const seen: string[] = [];
        const limiter = new RateLimiter((key) => {
          seen.push(key);
          return Effect.succeed(true);
        });

        yield* limiter.checkAsync(NOW, 'GET /me/export', ADDRESS, 'user-1', {}, {
          long: { ttl: 3_600_000, limit: 3, byUser: true },
        });

        expect(seen).toEqual(['GET /me/export user-1']);
      }),
    ));

  it('refuses a caller already over its local limit without asking the edge', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        let edgeCalls = 0;
        const limiter = new RateLimiter(() => {
          edgeCalls += 1;
          return Effect.succeed(true);
        });
        const check = () => limiter.checkAsync(NOW, ROUTE, ADDRESS, undefined, {}, twoPerSecond);

        yield* check();
        yield* check();
        const third = yield* check();
        expect(third).toBe(false);
        expect(edgeCalls).toBe(2);
      }),
    ));

  it('forgets the oldest key once it holds as many as it may', () => {
    const limiter = new RateLimiter();
    const once: Throttle = { short: { ttl: 60_000, limit: 1 }, long: { ttl: 60_000, limit: 1 } };
    ask(limiter, NOW, { ip: 'first', throttle: once });
    expect(ask(limiter, NOW, { ip: 'first', throttle: once }).allowed).toBe(false);

    // Two keys per caller, short and long: half the cap in new callers fills it.
    for (let index = 0; index < MAX_BUCKETS / 2; index += 1) ask(limiter, NOW, { ip: `caller-${index}`, throttle: once });

    expect(ask(limiter, NOW, { ip: 'first', throttle: once }).allowed).toBe(true);
  });
});
