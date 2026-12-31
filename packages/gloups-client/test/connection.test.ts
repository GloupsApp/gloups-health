import { CurrentPerson } from '@gloups/domain/CurrentPerson.context';
import { Gloups, GloupsHandlers } from '@gloups/domain/Gloups.model';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { PersonId } from '@gloups/domain/Person.id';
import { Session, Unauthorized } from '@gloups/domain/Session.middleware';
import { Throttle, Throttled } from '@gloups/domain/Throttle.middleware';
import { Silence } from '@gloups/domain/testing/silence';
import { PHOTO_MAX_BYTES } from '@gloups/contracts';
import * as Domain from '@alchemy.run/domain';
import { describe, expect, it, vi } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as HttpEffect from 'effect/http/HttpEffect';
import * as Layer from 'effect/Layer';
import * as Redacted from 'effect/Redacted';
import * as Stream from 'effect/Stream';

import { nativeConnection } from '../src/connection.ts';
import { PhotoServer } from '../src/photos.ts';
import { type Verdict, verdictOf } from '../src/verdict.ts';
import { asked, logged, monday } from './fixtures.ts';
import { answers } from './phone.ts';

const token = Redacted.make('sam');
type Answer = (request: Request) => Promise<Response> | Response;

/** The phone's connection, to a server that answers this. */
const over = (answer: Answer) =>
  nativeConnection({ origin: 'https://gloups.test', token }).pipe(
    Layer.provide(FetchHttpClient.layer),
    Layer.provide(
      Layer.succeed(
        FetchHttpClient.Fetch,
        // Bun's type of `fetch` has one more method.
        Object.assign(
          (...asked: Parameters<typeof fetch>) => Promise.resolve(answer(Reflect.construct(Request, asked))),
          { preconnect: () => {} },
        ),
      ),
    ),
  );

/** Whoever the token names is signed in. */
const SignedInByToken = Layer.succeed(Session, (effect, { headers }) => {
  const { authorization = '' } = headers;
  const [, name] = /^Bearer (.+)$/u.exec(authorization) ?? [];
  return name === undefined
    ? Unauthorized.make()
    : Effect.provideService(effect, CurrentPerson, { personId: PersonId.make(name) });
});

/** The Api itself, over HTTP. */
const served = (throttle: Layer.Layer<Throttle>) =>
  Layer.unwrap(
    Effect.gen(function* () {
      const api = yield* GloupsApi;
      return api.fetch.pipe(HttpEffect.toWebHandler, over);
    }),
  ).pipe(
    Layer.provide([Gloups.layer(GloupsHandlers).pipe(Layer.provide([Domain.InMemory, Silence])), SignedInByToken, throttle]),
  );
const Unlimited = Layer.succeed(Throttle, (effect) => effect);
const Busy = Layer.succeed(Throttle, () => Throttled.make());

/** What the outbox would do of a call's failure. */
const verdict = <A, E, R>(call: Effect.Effect<A, E, R>) => call.pipe(Effect.sandbox, Effect.flip, Effect.map(verdictOf));

const log = Effect.gen(function* () {
  const api = yield* GloupsApi.Client;
  const { day, eatenAt, items, mealId, mealType, photos, source, spread, title } = logged({ mealId: 'm-1' });
  return yield* api.LogMeal({ day, eatenAt, items, mealId, mealType, photos, source, spread, title }, { commandId: 'c-1' });
});
const ask = Effect.gen(function* () {
  const api = yield* GloupsApi.Client;
  const { aim, day, eatenAt, language, mealId, readingId } = asked({ mealId: 'm-1' });
  return yield* api.AskEstimate({ aim, day, eatenAt, language, mealId, readingId });
});

describe('a command', () => {
  it.live('carries the token, and is answered', () =>
    Effect.gen(function* () {
      const { version } = yield* log;
      expect(version).toBe(1);
      const api = yield* GloupsApi.Client;
      const day = yield* api.DaySheet.get(monday, { atLeast: { stream: `Day/${monday}`, version } });
      expect(day?.meals).toHaveLength(1);
    }).pipe(Effect.provide(served(Unlimited))),
  );

  it.live('is refused by name', () =>
    ask.pipe(verdict, answers({ _tag: 'Busy' }), Effect.provide(served(Busy))),
  );
});

const PAGE = '<html>An error page</html>';
const statuses: readonly (readonly [number, Verdict])[] = [
  [400, { _tag: 'Refused', reason: 'Unfit' }],
  [401, { _tag: 'Away' }],
  // A release half way, or a wall in front of the server: never the end of someone's meals.
  [403, { _tag: 'Broken' }],
  [404, { _tag: 'Broken' }],
  [410, { _tag: 'Broken' }],
  [413, { _tag: 'Refused', reason: 'Unfit' }],
  [429, { _tag: 'Busy' }],
  [500, { _tag: 'Broken' }],
  [502, { _tag: 'Away' }],
  [503, { _tag: 'Away' }],
  [504, { _tag: 'Away' }],
  [530, { _tag: 'Away' }],
];
/** Enough of a photo to be taken for one, of this many bytes. */
const jpeg = (size: number) => {
  const bytes = new Uint8Array(size);
  bytes.set([0xff, 0xd8, 0xff]);
  return bytes;
};
const save = Effect.flatMap(PhotoServer, ({ save: send }) => send('sam/m-1/0.jpg', jpeg(4)));

describe('an answer that is not the Api’s', () => {
  it.live.each(statuses)('of status %i is told apart, on a command and on a photo', ([status, expected]) =>
    Effect.gen(function* () {
      yield* log.pipe(verdict, answers(expected));
      yield* save.pipe(verdict, answers(expected));
    }).pipe(Effect.provide(over(() => new Response(status === 413 ? null : PAGE, { status })))),
  );

  it.live('such as the page of a hotel’s network, or none at all, is nobody’s', () =>
    Effect.gen(function* () {
      const page = over(() => new Response(PAGE, { headers: { 'content-type': 'text/html' } }));
      const nobody = over(() => Promise.reject(new TypeError('Network request failed')));
      yield* log.pipe(verdict, answers({ _tag: 'Away' }), Effect.provide(page));
      yield* log.pipe(verdict, answers({ _tag: 'Away' }), Effect.provide(nobody));
      yield* save.pipe(verdict, answers({ _tag: 'Away' }), Effect.provide(nobody));
      yield* save.pipe(verdict, answers({ _tag: 'Away' }), Effect.provide(page));
      const strangers = [() => new Response(null), () => Response.json({ hello: 'you' }), () => Response.json('kept')];
      for (const answer of strangers) {
        yield* save.pipe(verdict, answers({ _tag: 'Away' }), Effect.provide(over(answer)));
      }
    }),
  );
});

describe('a photo', () => {
  const requests: Request[] = [];
  const Kept = over((request) => {
    requests.push(request);
    return request.method === 'DELETE'
      ? new Response(null, { status: 204 })
      : Response.json({ key: 'sam/m-1/0.jpg' });
  });

  it.live('goes to the address its key names, with the token', () =>
    Effect.gen(function* () {
      requests.length = 0;
      const photos = yield* PhotoServer;
      yield* photos.save('sam/m-1/12.jpg', jpeg(5));
      yield* photos.remove('sam/m-1/12.jpg');
      expect(Arr.map(requests, ({ method, url }) => `${method} ${url}`)).toEqual([
        'PUT https://gloups.test/media/photos/m-1/12',
        'DELETE https://gloups.test/media/photos/m-1/12',
      ]);
      const body = yield* Effect.promise(() => (requests[0] as Request).bytes());
      expect(body).toEqual(jpeg(5));
      for (const { headers } of requests) expect(headers.get('authorization')).toBe('Bearer sam');
    }).pipe(Effect.provide(Kept)),
  );

  it.live.each([
    ['empty', 'sam/m-1/0.jpg', new Uint8Array(0)],
    ['over the limit', 'sam/m-1/0.jpg', jpeg(PHOTO_MAX_BYTES + 1)],
    ['no photo', 'sam/m-1/0.jpg', new TextEncoder().encode('<html></html>')],
    ['under a key from before the rebuild', 'sam/1762300000000-0a1b2c3d4e5f.jpg', jpeg(4)],
  ] as const)('that is %s never leaves', ([, key, photo]) =>
    Effect.gen(function* () {
      requests.length = 0;
      const photos = yield* PhotoServer;
      const refused = { _tag: 'Refused', reason: 'PhotoRefused' };
      yield* photos.save(key, photo).pipe(verdict, answers(refused));
      expect(requests).toEqual([]);
    }).pipe(Effect.provide(Kept)),
  );
});

it.live('a live read opens a socket the way React Native takes its headers', () =>
  Effect.gen(function* () {
    const opened: unknown[][] = [];
    class NativeSocket extends EventTarget {
      constructor(...args: unknown[]) {
        super();
        opened.push(args);
      }
      close() {}
    }
    vi.stubGlobal('WebSocket', NativeSocket);
    const api = yield* GloupsApi.Client;
    yield* api.DaySheet.watch(monday).pipe(Stream.runHead, Effect.timeoutOption('200 millis'));
    expect(opened[0]).toEqual([
      expect.stringMatching(/^wss:\/\/gloups\.test\/api\?read=/u),
      undefined,
      { headers: { authorization: 'Bearer sam' } },
    ]);
  }).pipe(Effect.ensuring(Effect.sync(() => vi.unstubAllGlobals())), Effect.provide(over(() => new Response(PAGE)))),
);
