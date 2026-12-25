import * as Cloudflare from '@alchemy.run/cloudflare';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import * as Test from '@alchemy.run/test/Bun';
import { dayOf } from '@gloups/domain/Day/Day.id';
import { PlanMeal } from '@gloups/domain/Day/PlanMeal.command';
import { ResizeMealItem } from '@gloups/domain/Day/ResizeMealItem.command';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import type { ShoppingState } from '@gloups/domain/Kitchen/Shopping.state';
import { StockUp } from '@gloups/domain/Kitchen/StockUp.command';
import { PersonId } from '@gloups/domain/Person.id';
import { addDays } from '@gloups/domain/rules/calendar';
import { planOf } from '@gloups/domain/rules/planned';
import * as Alchemy from 'alchemy';
import { expect } from 'bun:test';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Equal from 'effect/Equal';
import * as Fiber from 'effect/Fiber';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Layer from 'effect/Layer';
import * as Option from 'effect/Option';
import * as KeyValueStore from 'effect/persistence/KeyValueStore';
import * as AsyncResult from 'effect/reactivity/AsyncResult';
import * as Rec from 'effect/Record';
import * as Redacted from 'effect/Redacted';
import type * as Scope from 'effect/Scope';
import * as Stream from 'effect/Stream';

import { nativeConnection } from '../../src/connection.ts';
import { Outbox } from '../../src/Outbox.ts';
import { shownShopping } from '../../src/overlay.ts';
import { keptFor } from '../../src/phone.ts';
import { PhotoFiles, PhotoUnreadable } from '../../src/photos.ts';
import { SavedDay, SavedShopping } from '../../src/saved.ts';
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
      keptFor(person).pipe(
        Layer.provideMerge(
          nativeConnection({
            origin: new URL(url).origin,
            token: Redacted.make(token),
            // Bun takes headers where React Native takes protocols.
            openSocket: (address, headers) => Reflect.construct(WebSocket, [address, { headers }]),
          }),
        ),
      ),
    ),
    Layer.unwrap,
    Layer.provide([NoPhotos, KeyValueStore.layerMemory, FetchHttpClient.layer]),
  );

const works = <A, E>(name: string, body: Effect.Effect<A, E, Scope.Scope>) =>
  test(name, body.pipe(Effect.scoped), { timeout: 90_000 });

const sam = PersonId.make('0b8f6a44-9f0e-4d51-8f0b-2f4f0b6f3f11');
const alex = PersonId.make('1c9f6a44-9f0e-4d51-8f0b-2f4f0b6f3f22');
const monday = dayOf(sam, '2026-12-21');
const wednesday = dayOf(sam, '2026-12-23');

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
  'a dish planned in the place of another leaves on every phone the list the first one showed',
  Effect.gen(function* () {
    const dish = (title: string, names: readonly string[]) => ({
      plan: PlanMeal.make({ day: wednesday, mealType: 'dinner', plan: planOf({ title, totalKcal: 500 }) }),
      needs: StockUp.make({
        person: sam,
        lines: Arr.map(names, (name) => ({ name, quantity: null, alternative: null, usedFor: null })),
        plannedFor: { date: '2026-12-23', mealType: 'dinner', title },
        batchId: null,
        weekId: null,
      }),
    });
    const stew = dish('Stew', ['Lentils', 'Carrots']);
    const soup = dish('Soup', ['Carrots', 'Leeks']);
    const writes = { 's-1': stew.plan, 's-2': stew.needs, 's-3': soup.plan, 's-4': soup.needs };
    const first = yield* Layer.build(phoneOf({ person: sam }));
    const other = yield* Layer.build(phoneOf({ person: sam }));

    const shown = yield* Effect.gen(function* () {
      const outbox = yield* Outbox;
      const drafts = Arr.map(Rec.toEntries(writes), ([commandId, write], at) => ({
        commandId,
        at,
        draft: { write },
        uploaded: false,
        sent: false,
        tries: 0,
        waitsUntil: null,
        committed: null,
      }));
      const list = shownShopping({ person: sam, sheet: Option.none(), entries: drafts });
      yield* Effect.forEach(drafts, ({ commandId, draft }) => outbox.add(draft, commandId), {
        concurrency: 1,
        discard: true,
      });
      yield* outbox.flush;
      expect((yield* outbox.current).dropped).toEqual([]);
      return list;
    }).pipe(Effect.provide(first));
    expect(Arr.map(shown.items, ({ id, name }) => [id, name])).toEqual([
      ['s-4.0', 'Carrots'],
      ['s-4.1', 'Leeks'],
    ]);

    const isShown = (list: ShoppingState) => Equal.equals(list, shown);
    const list = yield* SavedShopping.changes({ person: sam }).pipe(
      Stream.map((result) => result.pipe(AsyncResult.value, Option.flatMap(({ state }) => state))),
      Stream.filter(Option.exists(isShown)),
      Stream.runHead,
      Effect.timeout('30 seconds'),
      Effect.provide(other),
    );
    expect(Option.flatten(list)).toEqual(Option.some(shown));

    // A week is the sheets of its seven days, all followed at once.
    const week = Arr.makeBy(7, (n) => dayOf(sam, addDays('2026-12-21', n)));
    const plans = yield* Effect.forEach(week, (day) => SavedDay.get({ day }), { concurrency: 'unbounded' }).pipe(
      Effect.map(
        Arr.map(({ state }) =>
          Option.match(state, { onNone: () => [], onSome: (day) => Arr.map(day.plans, ({ title }) => title) }),
        ),
      ),
      Effect.timeout('30 seconds'),
      Effect.provide(other),
    );
    expect(plans).toEqual([[], [], ['Soup'], [], [], [], []]);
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
