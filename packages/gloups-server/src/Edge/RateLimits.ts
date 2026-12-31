import * as Cloudflare from '@alchemy.run/cloudflare';
import { RateLimit, TooManyRequests } from '@gloups/contracts';
import { CurrentPerson } from '@gloups/domain/CurrentPerson.context';
import { Throttle, Throttled } from '@gloups/domain/Throttle.middleware';
import { Stage } from 'alchemy';
import { Context, Effect, Layer, Option, Result } from 'effect';
import { HttpServerRequest } from 'effect/http';
import { IpNetwork, NetAddress } from 'effect/net';
import { bindingContext } from '../binding-context.ts';
import { StrictCounter } from './StrictCounter.ts';

/** One counter for each number of calls a minute that something allows. Cloudflare tells them apart by number, across the account. */
const COUNTERS = { 30: 1003, 60: 1004, 120: 1006 } as const;
type Loose = keyof typeof COUNTERS;

/** So few that one too many matters, a password tried for one: Cloudflare's own counters would let them all through. */
type Strict = 3 | 5 | 10;
export type PerMinute = Strict | Loose;

const isLoose = (perMinute: PerMinute): perMinute is Loose => perMinute in COUNTERS;

/** For whatever names no limit of its own. */
export const USUAL: PerMinute = 60;

/** For what the journal keeps or reads by itself. A phone back online sends a day's writes at once. */
const JOURNAL: PerMinute = 120;

/** The calls that cost more: a model or a catalogue is asked, or a whole account is read. */
const COSTLY: Readonly<Record<string, PerMinute>> = {
  AskEstimate: USUAL,
  AskCoach: USUAL,
  AskKitchen: USUAL,
  MealTips: USUAL,
  FindProduct: USUAL,
  SearchProducts: USUAL,
  ProductAlternatives: USUAL,
  ExportAccount: 3,
};

interface Call {
  /** A fixed name: a route's template, or a command's. */
  readonly route: string;
  /** An address, a person, or a digest of what they typed. */
  readonly caller: string;
  readonly perMinute: PerMinute;
}

const counter = (perMinute: Loose) =>
  Cloudflare.Workers.RateLimit(`RL_${perMinute}`, {
    namespaceId: COUNTERS[perMinute],
    simple: { limit: perMinute, period: 60 },
  });

const makeRateLimits = Effect.gen(function* () {
  const stage = yield* Stage;
  const host = yield* bindingContext;
  const strict = yield* StrictCounter;
  const counters = {
    30: yield* counter(30),
    60: yield* counter(60),
    120: yield* counter(120),
  };
  return {
    /**
     * Counts a call, and says whether it may go on. A counter that does not
     * answer lets it through: its outage must not become everyone's.
     */
    allow: ({ route, caller, perMinute }: Call) => {
      // A preview counts in the same place as production, and must not spend its calls.
      const key = `${stage} ${route} ${caller}`;
      const asked = isLoose(perMinute)
        ? Effect.map(counters[perMinute].limit({ key }), ({ success }) => success)
        : strict.take(key, perMinute);
      return asked.pipe(
        // Nothing types how an object fails to answer.
        Effect.catchCause((cause) =>
          Effect.logWarning('A rate limit did not answer', cause).pipe(
            Effect.annotateLogs('gloups.operation', 'rate_limit'),
            Effect.as(true),
          ),
        ),
        Effect.provideContext(host),
      );
    },
  };
});

/** How often someone may call: counted strictly when it is a few times a minute, about right when it is more. */
export class RateLimits extends Context.Service<RateLimits, Effect.Success<typeof makeRateLimits>>()(
  '@gloups/server/Edge/RateLimits',
) {}

export const RateLimitsLive = Layer.effect(RateLimits, makeRateLimits);

/**
 * Whom an address counts as. One host holds a whole /64 of IPv6 addresses,
 * enough to walk around any limit, so it counts as one.
 */
export function counted(address: string): string {
  const parsed = NetAddress.ipFromString(address);
  if (Result.isFailure(parsed)) return address;
  const ip = NetAddress.toCanonical(parsed.success);
  return NetAddress.isIpv6Address(ip)
    ? IpNetwork.format(IpNetwork.fromAddressUnsafe(ip, 64))
    : NetAddress.formatIp(ip);
}

/** Where a request comes from, as Cloudflare tells it. A local run is not told. */
export const callerAddress = Effect.map(HttpServerRequest.HttpServerRequest, ({ remoteAddress }) =>
  Option.match(remoteAddress, { onNone: () => 'unknown', onSome: counted }),
);

/** Counts what `EdgeApi` serves, by address: nobody has said who they are yet. */
export const RateLimitLive = Layer.effect(
  RateLimit,
  Effect.gen(function* () {
    const limits = yield* RateLimits;
    return Effect.fn('RateLimit')(function* (effect, { endpoint }) {
      const caller = yield* callerAddress;
      const allowed = yield* limits.allow({ route: `${endpoint.method} ${endpoint.path}`, caller, perMinute: USUAL });
      return yield* allowed ? effect : TooManyRequests.make({});
    });
  }),
);

/** Counts the commands and questions of the journal, by person. */
export const ThrottleLive = Layer.effect(
  Throttle,
  Effect.gen(function* () {
    const limits = yield* RateLimits;
    return Effect.fn('Throttle')(function* (effect, { rpc }) {
      const { personId } = yield* CurrentPerson;
      const allowed = yield* limits.allow({
        route: rpc._tag,
        caller: personId,
        perMinute: COSTLY[rpc._tag] ?? JOURNAL,
      });
      return yield* allowed ? effect : Throttled.make();
    });
  }),
);
