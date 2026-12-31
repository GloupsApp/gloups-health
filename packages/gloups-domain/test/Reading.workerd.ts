import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Domain from '@alchemy.run/domain';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import * as Test from '@alchemy.run/test/Vitest';
import * as NodeHttpServer from '@effect/platform-node/NodeHttpServer';
import * as Alchemy from 'alchemy';
import * as Arr from 'effect/Array';
import * as Clock from 'effect/Clock';
import * as Context from 'effect/Context';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as FetchHttpClient from 'effect/http/FetchHttpClient';
import * as Headers from 'effect/http/Headers';
import * as HttpServer from 'effect/http/HttpServer';
import * as HttpServerRequest from 'effect/http/HttpServerRequest';
import * as HttpServerResponse from 'effect/http/HttpServerResponse';
import * as Layer from 'effect/Layer';
import * as RpcMiddleware from 'effect/rpc/RpcMiddleware';
import * as Schedule from 'effect/Schedule';
import * as Schema from 'effect/Schema';
import * as Socket from 'effect/socket/Socket';
import * as Stream from 'effect/Stream';
import * as Str from 'effect/String';
import { expect } from 'vitest';

import { dayOf } from '../src/Day/Day.id.ts';
import type { DayState } from '../src/Day/Day.state.ts';
import { PersonId } from '../src/Person.id.ts';
import { Session } from '../src/Session.middleware.ts';
import { chickenItem, done, part, riceItem } from './Reading.fixtures.ts';
import ReadingProbe, { DEADLINE, Line, PlatesApi } from './Reading.worker.ts';

/*
 * Plates read on Durable Objects, in a local workerd: what only the host does.
 * It reads two at once, delivers a run that died again, and keeps the deadline.
 * The test plays the model, over HTTP.
 */

/** What the model writes when asked for a plate. */
type Answer = Stream.Stream<typeof Line.Type>;
interface Plate {
  /** What it answers, call after call. Then nothing, for ever. */
  readonly answers: Answer[];
  asked: number;
  hungUp: number;
}
const plates = new Map<string, Plate>();

const dies: Answer = Stream.succeed({ _tag: 'Dies' });
const says = (...lines: readonly (typeof Line.Type)[]): Answer => Stream.fromIterable(lines);
/** A food, then no word more. */
const stops = (line: typeof Line.Type): Answer => Stream.concat(Stream.succeed(line), Stream.never);

const answering = Effect.gen(function* () {
  const { url } = yield* HttpServerRequest.HttpServerRequest;
  const plate = plates.get(Str.slice(1)(url));
  if (plate === undefined) return HttpServerResponse.empty({ status: 404 });
  plate.asked += 1;
  const written = (plate.answers.shift() ?? Stream.never).pipe(
    Stream.mapEffect((line) => Schema.encodeEffect(Line)(line)),
    Stream.map((line) => `${line}\n`),
    Stream.encodeText,
    Stream.onExit((exit) =>
      Effect.sync(() => {
        if (Exit.hasInterrupts(exit)) plate.hungUp += 1;
      }),
    ),
  );
  return HttpServerResponse.stream(written);
});

const Stack = Alchemy.Stack(
  'ReadingProbe',
  {
    providers: Layer.merge(Cloudflare.providers(), DomainCloudflare.providers()),
    state: Alchemy.inMemoryState(),
  },
  Effect.map(ReadingProbe, ({ url }) => ({ url: url.as<string>() })),
);

const { afterAll, beforeAll, deploy, destroy, test } = Test.make({
  providers: Layer.merge(Cloudflare.providers(), DomainCloudflare.providers()),
  state: Alchemy.inMemoryState(),
  dev: true,
});
const stack = beforeAll(deploy(Stack), { timeout: 180_000 });
const model = beforeAll(
  Effect.gen(function* () {
    const context = yield* Layer.build(NodeHttpServer.layerTest);
    const server = Context.get(context, HttpServer.HttpServer);
    yield* server.serve(answering);
    return HttpServer.formatAddress(server.address);
  }),
);
afterAll(destroy(Stack));

/** Someone of their own for each test, with a day and a phone. */
const phoneOf = Effect.fnUntraced(function* (name: string) {
  const { url } = yield* stack;
  const provider = yield* model;
  const person = PersonId.make(name);
  const day = dayOf(person, '2026-12-21');
  const headers = { authorization: person };
  const sockets = Layer.succeed(
    Socket.WebSocketConstructor,
    (address, protocols) => new WebSocket(address, { protocols, headers } as unknown as string[]),
  );
  const signed = RpcMiddleware.layerClient(Session, ({ next, request }) =>
    next({ ...request, headers: Headers.setAll(request.headers, headers) }),
  );
  const api = yield* PlatesApi.client.pipe(
    Effect.provide(
      Layer.merge(Domain.protocolWebSocket(`${url}/api`), signed).pipe(
        Layer.provide([FetchHttpClient.layer, sockets]),
      ),
    ),
  );

  /** Photographs a plate, which the model answers for this way, call after call. */
  const tell = Effect.fnUntraced(function* (mealId: string, ...answers: readonly Answer[]) {
    const plate: Plate = { answers: Arr.copy(answers), asked: 0, hungUp: 0 };
    plates.set(`${name}-${mealId}`, plate);
    const key = `${person}/${mealId}/0.jpg`;
    yield* api.AskEstimate({
      day,
      readingId: `r-${mealId}`,
      mealId,
      aim: { _tag: 'NewMeal', evidence: { _tag: 'Photo', key, note: `${provider}/${name}-${mealId}`, depth: null } },
      eatenAt: Date.UTC(2026, 11, 21, 12),
      language: 'en',
    });
    return plate;
  });
  /** Every state of the day until it is like this. */
  const watchUntil = (ends: (state: DayState) => boolean) =>
    api.DaySheet.watch(day).pipe(
      Stream.flatMap(({ state }) => (state === null ? Stream.empty : Stream.succeed(state))),
      Stream.takeUntil(ends),
      Stream.runCollect,
      Effect.timeout('60 seconds'),
    );
  /** The analyses set aside for them, once there are this many. */
  const holds = (count: number) =>
    api.Me.get(person).pipe(
      Effect.map((me) => expect(me?.analyses.ids).toHaveLength(count)),
      eventually,
    );
  return { api, day, holds, tell, watchUntil };
});

const eventually = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  check.pipe(Effect.sandbox, Effect.retry({ schedule: Schedule.spaced('100 millis'), times: 100 }));

const names = (foods: readonly { readonly name: string }[]) => Arr.map(foods, ({ name }) => name);
const failed = (day: DayState) => Arr.some(day.reading, (one) => one.failed !== null);
const whole = [part(riceItem), part(chickenItem), done()];

test(
  'reads two photos side by side, and shows the foods in order',
  Effect.gen(function* () {
    const { holds, tell, watchUntil } = yield* phoneOf('side');
    const slow = yield* tell('slow', stops(part(chickenItem)));
    yield* watchUntil((day) => day.reading[0]?.foods.length === 1);

    // The first is still being read all the while.
    yield* tell('quick', Stream.fromIterable(whole).pipe(Stream.schedule(Schedule.spaced('300 millis'))));
    const states = yield* watchUntil((day) => day.meals.length === 1);
    const shown = Arr.flatMap(states, (day) =>
      Arr.map(
        Arr.filter(day.reading, (one) => one.id === 'r-quick'),
        ({ foods }) => names(foods),
      ),
    );
    expect(shown).toContainEqual(['Rice']);
    expect(shown).toContainEqual(['Rice', 'Chicken']);
    const last = states[states.length - 1];
    expect(last).toMatchObject({
      meals: [{ id: 'quick', title: 'Rice and chicken', source: 'photo' }],
      reading: [{ id: 'r-slow', foods: [{ name: 'Chicken' }], failed: null }],
    });
    expect(slow).toMatchObject({ asked: 1, hungUp: 0 });
    yield* holds(2);
  }).pipe(Effect.scoped),
);

test(
  'hangs up on the model when the meal is removed, and gives the analysis back',
  Effect.gen(function* () {
    const { api, day, holds, tell, watchUntil } = yield* phoneOf('cancel');
    const plate = yield* tell('m', Stream.never);
    yield* eventually(Effect.sync(() => expect(plate.asked).toBe(1)));
    yield* api.RemoveMeal({ day, mealId: 'm' });
    yield* holds(0);
    yield* eventually(Effect.sync(() => expect(plate.hungUp).toBe(1)));
    const states = yield* watchUntil(() => true);
    expect(states).toMatchObject([{ meals: [], reading: [] }]);
  }).pipe(Effect.scoped),
);

test(
  'reads the plate again when a run dies, and mixes nothing of the two',
  Effect.gen(function* () {
    const { holds, tell, watchUntil } = yield* phoneOf('again');
    const plate = yield* tell('m', Stream.concat(says(part(chickenItem)), dies), says(part(riceItem), done({ items: [riceItem] })));
    const states = yield* watchUntil((day) => day.meals.length === 1);
    for (const { reading } of states) {
      for (const { attempt, foods } of reading) {
        expect(names(foods)).toEqual(foods.length === 0 ? [] : [attempt === 1 ? 'Chicken' : 'Rice']);
      }
    }
    expect(states[states.length - 1]).toMatchObject({ meals: [{ items: [{ name: 'Rice' }] }], reading: [] });
    expect(plate.asked).toBe(2);
    yield* holds(1);
  }).pipe(Effect.scoped),
);

test(
  'closes a model that goes quiet at its deadline, which a second run does not put off',
  Effect.gen(function* () {
    const { holds, tell, watchUntil } = yield* phoneOf('quiet');
    const asked = yield* Clock.currentTimeMillis;
    const half = Stream.fromEffect(Effect.sleep(`${DEADLINE / 2} seconds`)).pipe(Stream.drain);
    const plate = yield* tell('m', Stream.concat(half, dies), stops(part(riceItem)));
    const states = yield* watchUntil(failed);
    const waited = (yield* Clock.currentTimeMillis) - asked;

    expect(states[states.length - 1]).toMatchObject({
      meals: [],
      reading: [{ attempt: 2, foods: [{ name: 'Rice' }], failed: 'unavailable' }],
    });
    // The second run began after half the wait: started over, it would last half as much again.
    expect(waited).toBeGreaterThan(DEADLINE * 1000 - 500);
    expect(waited).toBeLessThan(DEADLINE * 1400);
    expect(plate.asked).toBe(2);
    yield* holds(0);
    yield* eventually(Effect.sync(() => expect(plate.hungUp).toBe(1)));
  }).pipe(Effect.scoped),
);

test(
  'asks the model twice at most',
  Effect.gen(function* () {
    const { holds, tell, watchUntil } = yield* phoneOf('dies');
    const plate = yield* tell('m', dies, dies, says(...whole));
    const states = yield* watchUntil(failed);
    expect(states[states.length - 1]).toMatchObject({ meals: [], reading: [{ failed: 'unavailable' }] });
    expect(plate.asked).toBe(2);
    yield* holds(0);
  }).pipe(Effect.scoped),
);
