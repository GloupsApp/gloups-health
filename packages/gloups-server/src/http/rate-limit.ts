import { BlockList, isIP } from 'node:net';
import { HttpException } from './errors';

interface Limit {
  readonly ttl: number;
  readonly limit: number;
  readonly byUser?: boolean;
}

export type Throttle = Partial<Record<'short' | 'long', Limit>>;

const defaults = {
  short: { ttl: 60_000, limit: 60 },
  long: { ttl: 3_600_000, limit: 600 },
} satisfies Record<string, Limit>;

const loopback = new BlockList();
loopback.addSubnet('127.0.0.0', 8, 'ipv4');
loopback.addAddress('::1', 'ipv6');

function isLoopback(address: string): boolean {
  return isIP(address) !== 0 && loopback.check(address, address.includes(':') ? 'ipv6' : 'ipv4');
}

function normalize(address: string): string {
  if (isIP(address) !== 6) return address;
  const bare = address.split('%')[0];
  const canonical = new URL(`http://[${bare}]`).hostname.slice(1, -1);
  if (canonical === '::1') return canonical;
  const mapped = /^::ffff:([\da-f]+):([\da-f]+)$/.exec(canonical);
  if (mapped) {
    const high = Number.parseInt(mapped[1], 16);
    const low = Number.parseInt(mapped[2], 16);
    return [high >> 8, high & 255, low >> 8, low & 255].join('.');
  }
  const [left, right] = canonical.split('::');
  const head = left === '' ? [] : left.split(':');
  const tail = right === undefined || right === '' ? [] : right.split(':');
  const zeros = Array.from({ length: 8 - head.length - tail.length }, () => '0');
  return [...head, ...zeros, ...tail].slice(0, 4).join(':');
}

export function clientIp(peer: string, forwarded: string | undefined): string {
  let address = peer;
  for (const hop of (forwarded ?? '').split(',').reverse()) {
    const next = hop.trim();
    if (!isLoopback(address) || isIP(next) === 0) break;
    address = next;
  }
  return normalize(address);
}

interface Bucket {
  expiresAt: number;
  blockedUntil: number;
  hits: number[];
}

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private sweepAt = 0;

  check(
    route: string,
    ip: string,
    userId: string | undefined,
    headers: Record<string, string>,
    throttle: Throttle | undefined,
  ): void {
    if (process.env.NODE_ENV === 'test') return;
    const now = Date.now();
    if (now >= this.sweepAt) {
      for (const [key, bucket] of this.buckets) {
        if (
          bucket.expiresAt <= now &&
          bucket.blockedUntil <= now &&
          !bucket.hits.some((hit) => hit > now)
        ) {
          this.buckets.delete(key);
        }
      }
      this.sweepAt = now + 60_000;
    }

    for (const name of ['short', 'long'] as const) {
      const limit: Limit = throttle?.[name] ?? defaults[name];
      const tracker = limit.byUser ? (userId ?? ip) : ip;
      const key = `${route} ${name} ${tracker}`;
      const bucket = this.buckets.get(key) ?? { expiresAt: 0, blockedUntil: 0, hits: [] };
      this.buckets.set(key, bucket);
      if (bucket.expiresAt <= now) bucket.expiresAt = now + limit.ttl;
      if (bucket.blockedUntil !== 0 && bucket.blockedUntil <= now) {
        bucket.hits = [];
        bucket.blockedUntil = 0;
      }
      if (bucket.blockedUntil === 0) {
        bucket.hits = bucket.hits.filter((hit) => hit > now);
        bucket.hits.push(now + limit.ttl);
        if (bucket.hits.length > limit.limit) bucket.blockedUntil = now + limit.ttl;
      }
      if (bucket.blockedUntil > now) {
        headers[`retry-after-${name}`] = String(Math.ceil((bucket.blockedUntil - now) / 1_000));
        throw new HttpException(
          { statusCode: 429, message: 'ThrottlerException: Too Many Requests' },
          429,
        );
      }
      headers[`x-ratelimit-limit-${name}`] = String(limit.limit);
      headers[`x-ratelimit-remaining-${name}`] = String(limit.limit - bucket.hits.length);
      headers[`x-ratelimit-reset-${name}`] = String(Math.ceil((bucket.expiresAt - now) / 1_000));
    }
  }
}
