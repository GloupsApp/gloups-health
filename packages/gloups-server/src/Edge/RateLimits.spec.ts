import * as Cloudflare from '@alchemy.run/cloudflare';
import { CurrentPerson } from '@gloups/domain/CurrentPerson.context';
import { PersonId } from '@gloups/domain/Person.id';
import { Throttle, Throttled } from '@gloups/domain/Throttle.middleware';
import { RuntimeContext, Stage } from 'alchemy';
import { describe, expect, it } from 'bun:test';
import { Effect, Layer, Logger } from 'effect';
import { counted, type PerMinute, RateLimits, RateLimitsLive, ThrottleLive } from './RateLimits.ts';
import { StrictCounter } from './StrictCounter.ts';

type Asked = Parameters<Cloudflare.Workers.RateLimitClient['limit']>[0];

/** Both sides: what each counter was asked, and what it answers. */
function counting(answer: (asked: Asked) => ReturnType<Cloudflare.Workers.RateLimitClient['limit']>) {
  const asked: string[] = [];
  const layer = RateLimitsLive.pipe(
    Layer.provide(
      Layer.succeed(Cloudflare.Workers.RateLimit, (binding) => {
        const { name, simple } = binding as Cloudflare.Workers.RateLimitBinding;
        return Effect.succeed({
          raw: Effect.die('not read here'),
          limit: (options: Asked) => {
            asked.push(`${name} ${simple.limit}/${simple.period} ${options.key}`);
            return answer(options);
          },
        });
      }),
    ),
    Layer.provide(
      Layer.succeed(StrictCounter, {
        take: (key, limit) => {
          asked.push(`strict ${limit}/60 ${key}`);
          return answer({ key }).pipe(
            Effect.orDie,
            Effect.map(({ success }) => success),
            Effect.provide(RuntimeContext.phantom),
          );
        },
      }),
    ),
    Layer.provide(Layer.succeed(Stage, 'pr-7')),
  );
  return { asked, layer };
}

const allow = (perMinute: PerMinute) =>
  Effect.flatMap(RateLimits, (limits) => limits.allow({ route: 'GET /things', caller: 'sam', perMinute }));

describe('a rate limit', () => {
  it('asks the counter of its size, a strict one for a few calls, apart for each stage', () => {
    const { asked, layer } = counting(({ key }) => Effect.succeed({ success: key === 'pr-7 GET /things sam' }));
    return Effect.runPromise(
      Effect.gen(function* () {
        const answers = yield* Effect.forEach([3, 5, 10, 30, 60, 120] as const, allow, { concurrency: 1 });
        expect(answers).toEqual([true, true, true, true, true, true]);
        expect(asked).toEqual([
          'strict 3/60 pr-7 GET /things sam',
          'strict 5/60 pr-7 GET /things sam',
          'strict 10/60 pr-7 GET /things sam',
          'RL_30 30/60 pr-7 GET /things sam',
          'RL_60 60/60 pr-7 GET /things sam',
          'RL_120 120/60 pr-7 GET /things sam',
        ]);
      }).pipe(Effect.provide(layer)),
    );
  });

  it('lets everyone through while its counter is down, and says so', () => {
    const { layer } = counting(() =>
      Effect.fail(new Cloudflare.Workers.RateLimitError({ message: 'down', cause: undefined })),
    );
    const said: unknown[] = [];
    const heard = Logger.layer([Logger.make(({ message }) => said.push(message))]);
    return Effect.runPromise(
      Effect.gen(function* () {
        const allowed = yield* Effect.all([allow(60), allow(5)], { concurrency: 1 });
        expect(allowed).toEqual([true, true]);
        expect(said).toHaveLength(2);
      }).pipe(Effect.provide([layer, heard])),
    );
  });
});

describe('Throttle', () => {
  const asks = (name: string) =>
    Effect.gen(function* () {
      const throttle = yield* Throttle;
      const options = { rpc: { _tag: name } } as unknown as Parameters<typeof throttle>[1];
      const done = Effect.succeed('done') as unknown as Parameters<typeof throttle>[0];
      return yield* throttle(done, options);
    }).pipe(Effect.scoped, Effect.provideService(CurrentPerson, { personId: PersonId.make('sam') }));

  it('counts each call by person, what costs more tightly and what the journal keeps more loosely', () => {
    const { asked, layer } = counting(({ key }) => Effect.succeed({ success: key !== 'pr-7 AskCoach sam' }));
    return Effect.runPromise(
      Effect.gen(function* () {
        const answered = yield* Effect.forEach(['ProductAlternatives', 'ExportAccount', 'ExportMonth', 'LogMeal'], asks, {
          concurrency: 1,
        });
        expect<unknown>(answered).toEqual(['done', 'done', 'done', 'done']);
        const refused = yield* Effect.flip(asks('AskCoach'));
        expect(refused).toEqual(Throttled.make());
        expect(asked).toEqual([
          'RL_60 60/60 pr-7 ProductAlternatives sam',
          'strict 3/60 pr-7 ExportAccount sam',
          'RL_120 120/60 pr-7 ExportMonth sam',
          'RL_120 120/60 pr-7 LogMeal sam',
          'RL_60 60/60 pr-7 AskCoach sam',
        ]);
      }).pipe(Effect.provide(ThrottleLive.pipe(Layer.provide(layer)))),
    );
  });
});

describe('an address', () => {
  it.each([
    ['as it is', '203.0.113.9', '203.0.113.9'],
    ['of IPv4 in the clothes of IPv6', '::ffff:203.0.113.9', '203.0.113.9'],
    ['the same in hexadecimal', '::ffff:cb00:7109', '203.0.113.9'],
    ['nobody can read', 'unknown', 'unknown'],
  ])('%s', (_, address, expected) => {
    expect(counted(address)).toBe(expected);
  });

  it('of IPv6 counts with its whole /64', () => {
    const one = counted('2001:db8:1:2:aaaa:bbbb:cccc:dddd');
    expect(counted('2001:DB8:1:2:0:0:0:FFFF')).toBe(one);
    expect(counted('2001:db8:1:3::1')).not.toBe(one);
  });
});
