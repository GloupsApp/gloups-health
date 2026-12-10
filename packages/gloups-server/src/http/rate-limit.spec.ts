import { describe, expect, it } from 'bun:test';
import { Effect } from 'effect';
import { RateLimiter, type Throttle } from './rate-limit';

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

  it('rejects immediately when the shared edge limiter denies the request', async () => {
    const seen: { key: string; maxPerMinute: number }[] = [];
    const limiter = new RateLimiter((key, maxPerMinute) => {
      seen.push({ key, maxPerMinute });
      return Effect.succeed(false);
    });
    const headers: Record<string, string> = {};

    const allowed = await Effect.runPromise(
      limiter.checkAsync(NOW, 'POST /api/auth/sign-in/email', '203.0.113.1', undefined, headers, {
        short: { ttl: 60_000, limit: 5 },
      }),
    );

    expect(allowed).toBe(false);
    expect(headers['retry-after-short']).toBe('60');
    expect(seen).toEqual([{ key: 'POST /api/auth/sign-in/email 203.0.113.1', maxPerMinute: 5 }]);
  });
});
