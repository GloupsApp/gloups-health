import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Domain from '@alchemy.run/domain';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import * as Test from '@alchemy.run/test/Vitest';
import * as Alchemy from 'alchemy';
import * as Arr from 'effect/Array';
import * as Clock from 'effect/Clock';
import * as Effect from 'effect/Effect';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Headers from 'effect/http/Headers';
import * as Layer from 'effect/Layer';
import * as RpcMiddleware from 'effect/rpc/RpcMiddleware';
import * as Schedule from 'effect/Schedule';
import * as Socket from 'effect/socket/Socket';
import * as Stream from 'effect/Stream';
import { expect } from 'vitest';

import { dayOf } from '../src/Day/Day.id.ts';
import { KitchenRunId } from '../src/Kitchen/KitchenRun.id.ts';
import type { ShoppingItem } from '../src/Kitchen/ShoppingItem.ts';
import { fittedPlan } from '../src/Kitchen/fitted.ts';
import { PersonId } from '../src/Person.id.ts';
import type { Language } from '../src/rules/language.ts';
import { planOf } from '../src/rules/planned.ts';
import { Session } from '../src/Session.middleware.ts';
import { dishes, profile, request } from './Kitchen.fixtures.ts';
import KitchenProbe, { DEADLINE, KitchenApi } from './Kitchen.worker.ts';

/*
 * The kitchen on Durable Objects, in a local workerd: what only the host does.
 * Its policies come by when they can, between two commands of a phone or after
 * both, and it delivers a run that died again.
 */

const Stack = Alchemy.Stack(
  'KitchenProbe',
  {
    providers: Layer.merge(Cloudflare.providers(), DomainCloudflare.providers()),
    state: Alchemy.inMemoryState(),
  },
  Effect.map(KitchenProbe, ({ url }) => ({ url: url.as<string>() })),
);

const { afterAll, beforeAll, deploy, destroy, test } = Test.make({
  providers: Layer.merge(Cloudflare.providers(), DomainCloudflare.providers()),
  state: Alchemy.inMemoryState(),
  dev: true,
});
const stack = beforeAll(deploy(Stack), { timeout: 180_000 });
afterAll(destroy(Stack));

const eventually = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  check.pipe(Effect.sandbox, Effect.retry({ schedule: Schedule.spaced('100 millis'), times: 200 }));

const tuesday = '2026-12-22';
const lunch = { date: tuesday, mealType: 'lunch' } as const;
const dinner = { date: tuesday, mealType: 'dinner' } as const;

/** Someone of their own for each test, known to the app, with a phone. */
const phoneOf = Effect.fnUntraced(function* (name: string) {
  const { url } = yield* stack;
  const person = PersonId.make(name);
  const headers = { authorization: person };
  const sockets = Layer.succeed(
    Socket.WebSocketConstructor,
    (address, protocols) => new WebSocket(address, { protocols, headers } as unknown as string[]),
  );
  const signed = RpcMiddleware.layerClient(Session, ({ next, request: sent }) =>
    next({ ...sent, headers: Headers.setAll(sent.headers, headers) }),
  );
  const api = yield* KitchenApi.client.pipe(
    Effect.provide(
      Layer.merge(Domain.protocolWebSocket(`${url}/api`), signed).pipe(Layer.provide([FetchHttpClient.layer, sockets])),
    ),
  );
  yield* api.SaveProfile({ person, profile: { ...profile, skippedMoments: [] } });

  /** Plans a dish and buys what it needs at once, as the phone does. */
  const plan = Effect.fnUntraced(function* (title: string, ...needs: readonly string[]) {
    const { mealType } = dinner;
    const ingredients = Arr.map(needs, (need) => ({ name: need, quantity: null, alternative: null }));
    yield* api.PlanMeal({
      day: dayOf(person, tuesday),
      mealType,
      plan: fittedPlan(planOf({ title, totalKcal: 500, ingredients })),
    });
    yield* api.StockUp({
      person,
      lines: Arr.map(ingredients, (line) => ({ ...line, usedFor: null })),
      plannedFor: { ...dinner, title },
      batchId: null,
      weekId: null,
    });
  });
  const askWeek = (run: string, language: Language) =>
    api.AskKitchen({
      run: KitchenRunId.make(`${person}.${run}`),
      wish: { _tag: 'Week', slots: [lunch, dinner] },
      language,
    });
  /** The run once it is over. */
  const ended = (run: string) =>
    api.KitchenRunSheet.watch(KitchenRunId.make(`${person}.${run}`)).pipe(
      Stream.flatMap(({ state }) => (state === null || state.status === 'writing' ? Stream.empty : Stream.succeed(state))),
      Stream.filter(({ status }) => status !== 'unasked'),
      Stream.runHead,
      Effect.flatMap(Effect.fromOption),
      Effect.timeout('60 seconds'),
    );
  /** What is to buy, once every policy has come by: it is the same two seconds later. */
  const buys = Effect.fnUntraced(function* (expected: readonly Partial<ShoppingItem>[]) {
    const isSo = api.ShoppingSheet.get(person).pipe(
      Effect.map((sheet) => expect(sheet?.items).toMatchObject(expected)),
    );
    yield* eventually(isSo);
    yield* Effect.sleep('2 seconds');
    yield* isSo;
  });
  return { api, askWeek, buys, ended, person, plan };
});

test(
  'buys what a dish shares with the one it takes the place of',
  Effect.gen(function* () {
    const { buys, plan } = yield* phoneOf('dishes');
    yield* plan('Cod rice', 'Rice', 'Cod');
    yield* plan('Salmon rice', 'Rice', 'Salmon');
    yield* buys([{ name: 'Rice' }, { name: 'Salmon' }]);
  }).pipe(Effect.scoped),
);

test(
  'buys for a second week on the same moments',
  Effect.gen(function* () {
    const { askWeek, buys, ended } = yield* phoneOf('weeks');
    yield* askWeek('w-1', 'en');
    yield* ended('w-1');
    yield* askWeek('w-2', 'fr');
    yield* ended('w-2');
    yield* buys([
      { name: 'Rice', plannedFor: { ...lunch, title: 'fr 2' }, weekId: 'w-2' },
      { name: 'Rice', plannedFor: { ...dinner, title: 'fr 1' }, weekId: 'w-2' },
    ]);
  }).pipe(Effect.scoped),
);

test(
  'keeps for a cooking session what the dish it takes the place of had on the list',
  Effect.gen(function* () {
    const { api, buys, ended, person, plan } = yield* phoneOf('session');
    yield* plan('Riz cantonais', 'Riz basmati', 'Petits pois');
    const run = KitchenRunId.make(`${person}.b-1`);
    yield* api.AskKitchen({ run, wish: { _tag: 'Batch', ...request }, language: 'fr' });
    yield* ended('b-1');
    yield* api.ConfirmBatch({ person, batchId: 'b-1', language: 'fr' });
    yield* buys([
      { name: 'Riz basmati', batchId: 'b-1', plannedFor: null },
      ...Arr.flatMap(dishes.shopping, ({ name }) => (name === 'Riz basmati' ? [] : [{ name, batchId: 'b-1' }])),
    ]);
  }).pipe(Effect.scoped),
);

test(
  'takes a week up where a run that died left it',
  Effect.gen(function* () {
    const { api, askWeek, buys, ended, person } = yield* phoneOf('again');
    yield* askWeek('w-1', 'en');
    const sheet = yield* ended('w-1');
    expect(sheet).toMatchObject({
      status: 'done',
      attempt: 2,
      parts: [{ plan: { title: 'en 2' } }, { plan: { title: 'en 1' } }],
    });
    const day = yield* api.DaySheet.get(dayOf(person, tuesday));
    expect(day?.plans).toMatchObject([{ title: 'en 2' }, { title: 'en 1' }]);
    yield* buys([{ name: 'Rice' }, { name: 'Rice' }]);
  }).pipe(Effect.scoped),
);

test(
  'asks the model twice at most',
  Effect.gen(function* () {
    const { askWeek, ended } = yield* phoneOf('dies');
    yield* askWeek('w-1', 'en');
    const sheet = yield* ended('w-1');
    expect(sheet).toMatchObject({ status: 'failed', attempt: 3, failure: 'ai_failed', parts: [] });
  }).pipe(Effect.scoped),
);

test(
  'ends a run whose model goes quiet at its deadline, which a second attempt does not put off',
  Effect.gen(function* () {
    const { askWeek, ended } = yield* phoneOf('quiet');
    const asked = yield* Clock.currentTimeMillis;
    yield* askWeek('w-1', 'en');
    const sheet = yield* ended('w-1');
    const waited = (yield* Clock.currentTimeMillis) - asked;
    expect(sheet).toMatchObject({ status: 'failed', attempt: 2, failure: 'ai_overloaded', parts: [{ _tag: 'Meal' }] });
    expect(waited).toBeGreaterThan(DEADLINE * 1000 - 500);
    expect(waited).toBeLessThan(DEADLINE * 1400);
  }).pipe(Effect.scoped),
);
