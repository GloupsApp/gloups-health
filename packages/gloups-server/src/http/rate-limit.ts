import { Array as Arr, Effect, Result, String as Str } from 'effect';
import { dual } from 'effect/Function';
import { IpNetwork, NetAddress } from 'effect/net';

/** Shared edge rate-limit check (e.g. Cloudflare Workers Rate Limit bindings). */
export type EdgeRateCheck = (key: string, maxPerMinute: number) => Effect.Effect<boolean>;

export interface Limit {
  readonly ttl: number;
  readonly limit: number;
  readonly byUser?: boolean;
}

export type Throttle = Partial<Record<'short' | 'long', Limit>>;

const defaults = {
  short: { ttl: 60_000, limit: 60 },
  long: { ttl: 3_600_000, limit: 600 },
} satisfies Record<string, Limit>;

/** An IPv4 address wearing IPv6 clothes reads as what it is. */
function parseIp(value: string): NetAddress.IpAddress | undefined {
  const parsed = NetAddress.ipFromString(value);
  return Result.isSuccess(parsed) ? NetAddress.toCanonical(parsed.success) : undefined;
}

/**
 * Who a request counts against. Forwarded hops are only believed from a local
 * proxy, read from the nearest one back, and an IPv6 client is its whole /64:
 * one host holds enough of those addresses to walk around any limit.
 */
export const clientIp: {
  (forwarded: string | undefined): (peer: string) => string;
  (peer: string, forwarded: string | undefined): string;
} = dual(2, (peer: string, forwarded: string | undefined): string => {
  let address = parseIp(Arr.headNonEmpty(Str.split(peer, '%')));
  if (address === undefined) return peer;
  for (const hop of Arr.reverse(Str.split(forwarded ?? '', ','))) {
    const next = parseIp(Str.trim(hop));
    if (!NetAddress.isLoopback(address) || next === undefined) break;
    address = next;
  }
  return NetAddress.isIpv6Address(address) && !NetAddress.isLoopback(address)
    ? IpNetwork.format(IpNetwork.fromAddressUnsafe(address, 64))
    : NetAddress.formatIp(address);
});

/** Keys kept per isolate: a few megabytes at most. */
export const MAX_BUCKETS = 10_000;

interface Bucket {
  expiresAt: number;
  blockedUntil: number;
  hits: number[];
}

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private sweepAt = 0;

  constructor(private readonly edgeCheck?: EdgeRateCheck) {}

  checkAsync(
    now: number,
    route: string,
    ip: string,
    userId: string | undefined,
    headers: Record<string, string>,
    throttle: Throttle | undefined,
  ): Effect.Effect<boolean> {
    const edge = this.edgeCheck;
    const checkLocal = () => this.check(now, route, ip, userId, headers, throttle);
    if (edge === undefined) return Effect.sync(checkLocal);
    const shortLimit = Math.min(throttle?.short?.limit ?? defaults.short.limit, throttle?.long?.limit ?? Infinity);
    const byUser = throttle?.short?.byUser ?? throttle?.long?.byUser ?? false;
    const tracker = byUser ? (userId ?? ip) : ip;
    return Effect.suspend(() => {
      // A caller already refused here does not spend the shared budget.
      if (!checkLocal()) return Effect.succeed(false);
      return edge(`${route} ${tracker}`, shortLimit).pipe(
        Effect.tap((allowed) =>
          Effect.sync(() => {
            if (!allowed) headers['retry-after-short'] = '60';
          }),
        ),
      );
    });
  }

  check(
    now: number,
    route: string,
    ip: string,
    userId: string | undefined,
    headers: Record<string, string>,
    throttle: Throttle | undefined,
  ): boolean {
    if (now >= this.sweepAt) {
      for (const [key, bucket] of this.buckets) {
        if (
          bucket.expiresAt <= now &&
          bucket.blockedUntil <= now &&
          !Arr.some(bucket.hits, (hit) => hit > now)
        ) {
          this.buckets.delete(key);
        }
      }
      this.sweepAt = now + 60_000;
    }

    for (const name of ['short', 'long'] as const) {
      const limit: Limit = throttle?.[name] ?? defaults[name];
      const tracker = limit.byUser === true ? (userId ?? ip) : ip;
      const key = `${route} ${name} ${tracker}`;
      let bucket = this.buckets.get(key);
      if (bucket === undefined) {
        bucket = { expiresAt: 0, blockedUntil: 0, hits: [] };
        this.buckets.set(key, bucket);
        // A flood of new addresses cannot grow memory without end: the least recently seen key goes.
        const oldest = this.buckets.keys().next();
        if (this.buckets.size > MAX_BUCKETS && oldest.done !== true) this.buckets.delete(oldest.value);
      } else {
        this.buckets.delete(key);
        this.buckets.set(key, bucket);
      }
      if (bucket.expiresAt <= now) bucket.expiresAt = now + limit.ttl;
      if (bucket.blockedUntil !== 0 && bucket.blockedUntil <= now) {
        bucket.hits = [];
        bucket.blockedUntil = 0;
      }
      if (bucket.blockedUntil === 0) {
        bucket.hits = Arr.filter(bucket.hits, (hit) => hit > now);
        bucket.hits.push(now + limit.ttl);
        if (bucket.hits.length > limit.limit) bucket.blockedUntil = now + limit.ttl;
      }
      if (bucket.blockedUntil > now) {
        headers[`retry-after-${name}`] = String(Math.ceil((bucket.blockedUntil - now) / 1_000));
        return false;
      }
      headers[`x-ratelimit-limit-${name}`] = String(limit.limit);
      headers[`x-ratelimit-remaining-${name}`] = String(limit.limit - bucket.hits.length);
      headers[`x-ratelimit-reset-${name}`] = String(Math.ceil((bucket.expiresAt - now) / 1_000));
    }
    return true;
  }
}
