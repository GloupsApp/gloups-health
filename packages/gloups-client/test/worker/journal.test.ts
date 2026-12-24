import * as Cloudflare from '@alchemy.run/cloudflare';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import * as Test from '@alchemy.run/test/Bun';
import { dayOf } from '@gloups/domain/Day/Day.id';
import { ResizeMealItem } from '@gloups/domain/Day/ResizeMealItem.command';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { PersonId } from '@gloups/domain/Person.id';
import * as Alchemy from 'alchemy';
import { expect } from 'bun:test';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Fiber from 'effect/Fiber';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as KeyValueStore from 'effect/persistence/KeyValueStore';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Redacted from 'effect/Redacted';
import type * as Scope from 'effect/Scope';
import * as Stream from 'effect/Stream';

import { Outbox } from '../../src/Outbox.ts';
import { signedIn } from '../../src/phone.ts';
import { PhotoFiles, PhotoUnreadable } from '../../src/photos.ts';
import { SavedDay } from '../../src/saved.ts';
import { logged, rice } from '../fixtures.ts';
import JournalProbe from './journal.worker.ts';

const providers = Layer.mergeAll(Cloudflare.providers(), DomainCloudflare.providers());
const Stack = Alchemy.Stack(
  'JournalProbe',
  { providers, state: Alchemy.inMemoryState() },
  Effect.map(JournalProbe, ({ url }) => ({ url: url.as<string>() })),
);
const { test, beforeAll, afterAll, deploy, destroy } = Test.make({
  providers,
  state: Alchemy.inMemoryState(),
  dev: true,
});
const deployed = beforeAll(deploy(Stack), { timeout: 180_000 });
afterAll(destroy(Stack));

const NoPhotos = Layer.succeed(
  PhotoFiles,
  PhotoFiles.of({ read: () => PhotoUnreadable.make(), remove: () => Effect.void, removeAll: Effect.void }),
);

/** The app of someone, signed in with this token, on a phone that has just been bought. */
const phoneOf = ({ person, token = person }: { readonly person: PersonId; readonly token?: string }) =>
  deployed.pipe(
    Effect.map(({ url }) =>
      signedIn({
        person,
        origin: new URL(url).origin,
        token: Redacted.make(token),
        // Bun takes headers where React Native takes protocols.
        openSocket: (address, headers) => Reflect.construct(WebSocket, [address, { headers }]),
      }),
    ),
    Layer.unwrap,
    Layer.provide([NoPhotos, KeyValueStore.layerMemory, FetchHttpClient.layer]),
  );

const works = <A, E>(name: string, body: Effect.Effect<A, E, Scope.Scope>) =>
  test(name, body.pipe(Effect.scoped), { timeout: 90_000 });

const sam = PersonId.make('0b8f6a44-9f0e-4d51-8f0b-2f4f0b6f3f11');
const alex = PersonId.make('1c9f6a44-9f0e-4d51-8f0b-2f4f0b6f3f22');
const monday = dayOf(sam, '2026-12-21');

/** How much rice the day holds, null when it holds no meal. */
const riceOf = (result: AsyncResult.AsyncResult<typeof SavedDay.success.Type, unknown>) =>
  result.pipe(
    AsyncResult.value,
    Option.flatMap(({ state }) => state),
    Option.flatMap(({ meals }) => Arr.head(meals)),
    Option.match({ onNone: () => null, onSome: ({ items }) => items[0]?.portion.quantity }),
  );

/** Follows the day until it holds that much. */
const follows = (grams: number) =>
  SavedDay.changes({ day: monday }).pipe(
    Stream.map(riceOf),
    Stream.filter((held) => held === grams),
    Stream.runHead,
    Effect.timeout('30 seconds'),
  );

works(
  'what the outbox sends reaches a screen that follows the day on another phone',
  Effect.gen(function* () {
    const other = yield* Layer.build(phoneOf({ person: sam }));
    const first = yield* follows(100).pipe(Effect.provide(other), Effect.forkChild);
    yield* Effect.gen(function* () {
      const outbox = yield* Outbox;
      yield* outbox.add({ write: logged({ day: monday, mealId: 'm-1', items: [rice] }) }, 'c-1');
      yield* outbox.flush;
      yield* Fiber.join(first);
      const second = yield* follows(200).pipe(Effect.provide(other), Effect.forkChild);
      const write = ResizeMealItem.make({ day: monday, mealId: 'm-1', itemId: 'm-1.0', quantity: 200 });
      yield* outbox.add({ write }, 'c-2');
      const seen = yield* Fiber.join(second);
      expect(seen).toEqual(Option.some(200));
      const { dropped, entries } = yield* outbox.current;
      expect([dropped.length, Arr.filter(entries, ({ committed }) => committed === null).length]).toEqual([0, 0]);
    }).pipe(Effect.provide(phoneOf({ person: sam })));
  }),
);

works(
  'a live read is refused by name, at once: a stranger’s, and that of nobody',
  Effect.gen(function* () {
    const read = SavedDay.get({ day: monday }).pipe(Effect.flip, Effect.timeout('20 seconds'));
    const followed = Effect.gen(function* () {
      const api = yield* GloupsApi.Client;
      return yield* api.DaySheet.watch(monday).pipe(Stream.runHead, Effect.flip, Effect.timeout('20 seconds'));
    });
    const both = Effect.all([read, followed], { concurrency: 1 });
    const stranger = yield* both.pipe(Effect.provide(phoneOf({ person: alex })));
    expect(stranger).toMatchObject([{ _tag: 'Rejected', rejection: { _tag: 'NotYours' } }, { _tag: 'NotYours' }]);
    const nobody = yield* both.pipe(Effect.provide(phoneOf({ person: sam, token: '' })));
    expect(nobody).toMatchObject([{ _tag: 'Denied', error: { _tag: 'Unauthorized' } }, { _tag: 'Unauthorized' }]);
  }),
);
