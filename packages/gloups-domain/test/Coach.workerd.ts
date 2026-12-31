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

import { turnOf } from '../src/Coach/Turn.id.ts';
import { dayOf } from '../src/Day/Day.id.ts';
import { PersonId } from '../src/Person.id.ts';
import { dayKey } from '../src/rules/calendar.ts';
import { Session } from '../src/Session.middleware.ts';
import CoachProbe, { CoachingApi, DEADLINE, Line } from './Coach.worker.ts';

/*
 * The coach on Durable Objects, in a local workerd: what only the host does. It
 * goes on with nobody watching, delivers a run that died again, keeps the
 * deadline and forgets a cleared thread. The test plays the model, over HTTP.
 */

/** What the model writes and does when asked. */
type Answer = Stream.Stream<typeof Line.Type>;
interface Asked {
  /** What it answers, call after call. Then nothing, for ever. */
  readonly answers: Answer[];
  asked: number;
  hungUp: number;
}
const questions = new Map<string, Asked>();

const says = (...lines: readonly (typeof Line.Type)[]): Answer => Stream.fromIterable(lines);
const wrote = (text: string): typeof Line.Type => ({ _tag: 'Wrote', text });
const answered = (text: string): typeof Line.Type => ({ _tag: 'Answered', text });
const dies: typeof Line.Type = { _tag: 'Dies' };

const answering = Effect.gen(function* () {
  const { url } = yield* HttpServerRequest.HttpServerRequest;
  const question = questions.get(Str.slice(1)(url));
  if (question === undefined) return HttpServerResponse.empty({ status: 404 });
  question.asked += 1;
  const written = (question.answers.shift() ?? Stream.never).pipe(
    Stream.mapEffect((line) => Schema.encodeEffect(Line)(line)),
    Stream.map((line) => `${line}\n`),
    Stream.encodeText,
    Stream.onExit((exit) =>
      Effect.sync(() => {
        if (Exit.hasInterrupts(exit)) question.hungUp += 1;
      }),
    ),
  );
  return HttpServerResponse.stream(written);
});

const Stack = Alchemy.Stack(
  'CoachProbe',
  {
    providers: Layer.merge(Cloudflare.providers(), DomainCloudflare.providers()),
    state: Alchemy.inMemoryState(),
  },
  Effect.map(CoachProbe, ({ url }) => ({ url: url.as<string>() })),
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

const eventually = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  check.pipe(Effect.sandbox, Effect.retry({ schedule: Schedule.spaced('100 millis'), times: 100 }));

/** Someone of their own for each test, with a phone. */
const phoneOf = Effect.fnUntraced(function* (name: string) {
  const { url } = yield* stack;
  const provider = yield* model;
  const person = PersonId.make(name);
  const headers = { authorization: person };
  const sockets = Layer.succeed(
    Socket.WebSocketConstructor,
    (address, protocols) => new WebSocket(address, { protocols, headers } as unknown as string[]),
  );
  const signed = RpcMiddleware.layerClient(Session, ({ next, request }) =>
    next({ ...request, headers: Headers.setAll(request.headers, headers) }),
  );
  const api = yield* CoachingApi.client.pipe(
    Effect.provide(
      Layer.merge(Domain.protocolWebSocket(`${url}/api`), signed).pipe(Layer.provide([FetchHttpClient.layer, sockets])),
    ),
  );

  /** Asks the coach, whose model answers this way, call after call. */
  const ask = Effect.fnUntraced(function* (turn: string, ...answers: readonly Answer[]) {
    const asked: Asked = { answers: Arr.copy(answers), asked: 0, hungUp: 0 };
    questions.set(`${name}-${turn}`, asked);
    yield* api.AskCoach({ turn: turnOf(person, turn), message: `${provider}/${name}-${turn}`, language: 'fr' });
    return asked;
  });
  /** Every state of a turn until it is over, or like this. */
  const watch = (turn: string, status?: string) =>
    api.CoachTurnSheet.watch(turnOf(person, turn)).pipe(
      Stream.flatMap(({ state }) => (state === null ? Stream.empty : Stream.succeed(state))),
      Stream.takeUntil((sheet) =>
        status === undefined ? sheet.status !== 'thinking' && sheet.status !== 'writing' : sheet.status === status,
      ),
      Stream.runCollect,
      Effect.timeout('60 seconds'),
    );
  /** What is set aside for them, once it is this much. */
  const holds = (expected: { readonly questions: number; readonly analyses: number }) =>
    api.Me.get(person).pipe(
      Effect.map((me) =>
        expect({ questions: me?.questions.ids.length, analyses: me?.analyses.ids.length }).toEqual(expected),
      ),
      eventually,
    );
  return { api, ask, holds, person, watch };
});

test(
  'goes on with nobody watching, and whoever comes back reads the whole answer',
  Effect.gen(function* () {
    const words = Arr.makeBy(20, (index) => `mot${index} `);
    const whole = Arr.join(words, '');
    const slowly = says(...Arr.map(words, wrote), answered(whole)).pipe(Stream.schedule(Schedule.spaced('150 millis')));
    const asked = yield* Effect.scoped(
      Effect.gen(function* () {
        const { ask, watch } = yield* phoneOf('away');
        const question = yield* ask('one', slowly);
        yield* watch('one', 'writing');
        return question;
      }),
    );
    yield* Effect.sleep('1 second');
    const { holds, watch } = yield* phoneOf('away');
    const states = yield* watch('one');
    expect(states[0]?.text).toContain('mot3 ');
    expect(states[states.length - 1]).toMatchObject({ status: 'answered', text: whole });
    expect(asked).toMatchObject({ asked: 1, hungUp: 0 });
    yield* holds({ questions: 1, analyses: 0 });
  }).pipe(Effect.scoped),
);

test(
  'hangs up when stopped, and gives back the question of a coach that had not said a word',
  Effect.gen(function* () {
    const { api, ask, holds, person, watch } = yield* phoneOf('stop');
    const asked = yield* ask('one', Stream.never);
    yield* eventually(Effect.sync(() => expect(asked.asked).toBe(1)));
    yield* api.CancelTurn({ turn: turnOf(person, 'one') });
    yield* watch('one', 'cancelled');
    yield* holds({ questions: 0, analyses: 0 });
    yield* eventually(Effect.sync(() => expect(asked.hungUp).toBe(1)));
    // The thread is free: the next question can come.
    yield* eventually(ask('two', says(answered('Oui.'))));
    yield* watch('two', 'answered');
  }).pipe(Effect.scoped),
);

test(
  'after a run that died past a gesture, says what was done and logs nothing twice',
  Effect.gen(function* () {
    const { api, ask, holds, person, watch } = yield* phoneOf('crash');
    const now = yield* Clock.currentTimeMillis;
    const today = dayKey(now, 'Europe/Paris');
    const asked = yield* ask('one', says({ _tag: 'Logs', callId: 'call-1' }, dies), says({ _tag: 'Logs', callId: 'call-2' }));
    const states = yield* watch('one');
    expect(states[states.length - 1]).toMatchObject({
      status: 'answered',
      text: 'Café au lait noté, 90 kcal.',
      meals: [{ id: 'coach_one_0' }],
    });
    expect(asked.asked).toBe(1);
    const day = yield* api.DaySheet.get(dayOf(person, today));
    expect(day?.meals).toHaveLength(1);
    yield* holds({ questions: 1, analyses: 1 });
  }).pipe(Effect.scoped),
);

test(
  'gives up at the deadline, which a second run does not put off',
  Effect.gen(function* () {
    const { ask, holds, watch } = yield* phoneOf('quiet');
    const began = yield* Clock.currentTimeMillis;
    const half = Stream.fromEffect(Effect.sleep(`${DEADLINE / 2} seconds`)).pipe(Stream.drain);
    const asked = yield* ask('one', Stream.concat(half, says(dies)), Stream.concat(says(wrote('Il')), Stream.never));
    const states = yield* watch('one');
    const waited = (yield* Clock.currentTimeMillis) - began;
    expect(states[states.length - 1]).toMatchObject({ status: 'failed', code: 'ai_overloaded' });
    expect(waited).toBeGreaterThan(DEADLINE * 1000 - 500);
    expect(waited).toBeLessThan(DEADLINE * 1400);
    expect(asked.asked).toBe(2);
    yield* holds({ questions: 0, analyses: 0 });
    yield* eventually(Effect.sync(() => expect(asked.hungUp).toBe(1)));
  }).pipe(Effect.scoped),
);

test(
  'forgets a cleared thread, the answer being written included',
  Effect.gen(function* () {
    const { api, ask, holds, person, watch } = yield* phoneOf('clear');
    yield* ask('one', says(answered('Oui.')));
    yield* watch('one', 'answered');
    const asked = yield* eventually(ask('two', Stream.never));
    yield* eventually(Effect.sync(() => expect(asked.asked).toBe(1)));

    yield* api.ClearThread({ person });
    yield* eventually(Effect.sync(() => expect(asked.hungUp).toBe(1)));
    const forgotten = Effect.gen(function* () {
      const sheets = yield* Effect.forEach(['one', 'two'], (turn) => api.CoachTurnSheet.get(turnOf(person, turn)), {
        concurrency: 1,
      });
      const thread = yield* api.Conversation.get(person);
      expect({ sheets, turns: thread?.turns }).toEqual({ sheets: [null, null], turns: [] });
    });
    yield* eventually(forgotten);
    // The first was answered; the second had not said a word.
    yield* holds({ questions: 1, analyses: 0 });
    yield* ask('three', says(answered('Bonjour.')));
    yield* watch('three', 'answered');
    const thread = yield* eventually(
      api.Conversation.get(person).pipe(
        Effect.tap((now) => Effect.sync(() => expect(now?.turns).toHaveLength(1))),
      ),
    );
    expect(thread?.turns).toMatchObject([{ text: 'Bonjour.' }]);
  }).pipe(Effect.scoped),
);
