import { afterAll as afterAllTests, describe, expect, spyOn } from 'bun:test';
import * as Domain from '@alchemy.run/domain';
import * as Test from '@alchemy.run/test/Bun';
import type { Estimation } from '@gloups/domain/Ai/Estimation';
import { turnOf } from '@gloups/domain/Coach/Turn.id';
import { dayOf } from '@gloups/domain/Day/Day.id';
import { GloupsApi } from '@gloups/domain/GloupsApi.api';
import { KitchenRunId } from '@gloups/domain/Kitchen/KitchenRun.id';
import { PersonId } from '@gloups/domain/Person.id';
import { Session } from '@gloups/domain/Session.middleware';
import * as Alchemy from 'alchemy';
import {
  Array as Arr,
  Config,
  ConfigProvider,
  Effect,
  Layer,
  Option,
  Result,
  Schedule,
  Schema,
  type Scope,
  Stream,
  String as Str,
} from 'effect';
import {
  Cookies,
  FetchHttpClient,
  Headers as EffectHeaders,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
} from 'effect/http';
import { RpcMiddleware } from 'effect/rpc';
import * as Socket from 'effect/socket/Socket';
import { KEPT_ATTRIBUTES } from '../../src/Telemetry/PrivateTelemetry.ts';
import { ApiStack, configured, providers, SECRETS, Stack } from '../stack.ts';
import { linesOf, type Received, spansOf } from './telemetry.otlp.ts';

/*
 * The API's own Worker beside the web's, as they are deployed. What each part
 * does is tested in the files next to this one: here, that they hold together.
 */

/** A preview already deployed, to run the first tests against it instead of a local one. */
const deployed = Effect.runSync(
  Config.all({ api: Config.NonEmptyString('GLOUPS_TEST_API'), web: Config.NonEmptyString('GLOUPS_TEST_WEB') }).pipe(
    Config.option,
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv()),
  ),
);

const received: Received[] = [];
const collector = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: (request) =>
    request.arrayBuffer().then((bytes) => {
      const { pathname } = new URL(request.url);
      received.push({ path: pathname, headers: request.headers, body: new Uint8Array(bytes) });
      return Response.json({});
    }),
});

const encoded = Schema.encodeResult(Schema.fromJsonString(Schema.Unknown));
const json = (value: unknown) => Result.getOrThrow(encoded(value));

/** What the model answers, in the provider's own streaming format. */
const RICE = {
  title: 'Rice',
  mealType: 'lunch',
  uncertainty: 0.15,
  notFood: false,
  scale: '',
  items: [
    {
      name: 'White rice',
      quantity: 200,
      unit: 'g',
      grams: 200,
      ciqualCode: 9104,
      hidden: false,
      alternatives: [],
      confidence: 0.9,
      kcal: 300,
      proteinG: 6,
      carbG: 65,
      fatG: 1,
      fiberG: 2,
      alcoholG: 0,
    },
  ],
} satisfies Estimation;
const answer = Arr.join(
  Arr.map(
    [
      {
        type: 'message_start',
        message: {
          id: 'msg_synthetic',
          type: 'message',
          role: 'assistant',
          model: 'synthetic',
          content: [],
          stop_reason: null,
          stop_sequence: null,
          usage: { input_tokens: 10, output_tokens: 1 },
        },
      },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: json(RICE) } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } },
      { type: 'message_stop' },
    ],
    (event) => `event: ${event.type}\ndata: ${json(event)}\n\n`,
  ),
  '',
);
const askedOfModel: (string | null)[] = [];
const model = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: (request) => {
    askedOfModel.push(request.headers.get('x-api-key'));
    return new Response(answer, { headers: { 'content-type': 'text/event-stream' } });
  },
});

/** What the Workers' process prints comes out of this one. */
const printed: string[] = [];
const listeners = Arr.map(['log', 'info', 'warn', 'error', 'debug'] as const, (level) =>
  spyOn(console, level).mockImplementation((...words: unknown[]) => {
    printed.push(Bun.inspect(words));
  }),
);
afterAllTests(() => {
  for (const listener of listeners) listener.mockRestore();
  return Promise.all([collector.stop(true), model.stop(true)]);
});

const { test, beforeAll, afterAll, deploy, destroy } = Test.make({
  providers,
  state: Alchemy.inMemoryState(),
  dev: true,
});

const { BETTER_AUTH_SECRET } = SECRETS;
const local = Option.match(deployed, {
  onNone: () => {
    // Nobody tells this preview where its web is: the deploy finds out.
    const env = { BETTER_AUTH_SECRET, GLOUPS_TELEMETRY_URL: `http://127.0.0.1:${collector.port}` };
    afterAll(destroy(Stack, { stage: 'pr-7' }));
    return beforeAll(deploy(Stack, { stage: 'pr-7' }).pipe(configured(env)), { timeout: 180_000 });
  },
  onSome: (addresses) => Effect.succeed(addresses),
});

type DeployServices = Effect.Services<ReturnType<typeof deploy>>;
const run = <A, E>(name: string, effect: () => Effect.Effect<A, E, Scope.Scope>) =>
  test(name, Effect.scoped(Effect.suspend(effect)), { timeout: 90_000 });
/** What a preview cannot show: these deploy a stage of their own, or read what one sends out. */
const runHere = <A, E>(name: string, effect: () => Effect.Effect<A, E, DeployServices | Scope.Scope>) =>
  test.skipIf(Option.isSome(deployed))(name, Effect.scoped(Effect.suspend(effect)), { timeout: 180_000 });

const eventually = <A, E, R>(check: Effect.Effect<A, E, R>) =>
  check.pipe(Effect.sandbox, Effect.retry({ schedule: Schedule.spaced('200 millis'), times: 150 }));

interface Call {
  readonly headers?: Readonly<Record<string, string>>;
  readonly json?: unknown;
  /** What a photo holds after its first bytes. */
  readonly jpeg?: string;
}

const photographed = (text: string) => Uint8Array.of(0xff, 0xd8, 0xff, ...new TextEncoder().encode(text));

/** One request, whatever its status, its redirect handed back. */
const send = (method: 'GET' | 'HEAD' | 'POST' | 'PUT', url: string, { headers = {}, jpeg, json: body }: Call = {}) => {
  let request = HttpClientRequest.make(method)(url, { headers });
  if (body !== undefined) request = HttpClientRequest.bodyJsonUnsafe(request, body);
  if (jpeg !== undefined) request = HttpClientRequest.bodyUint8Array(request, photographed(jpeg), 'image/jpeg');
  return HttpClient.execute(request).pipe(
    Effect.provideService(FetchHttpClient.RequestInit, { redirect: 'manual' }),
    Effect.provide(FetchHttpClient.layer),
  );
};

/** Two Workers just deployed do not reach each other at once. */
const stack = beforeAll(
  Effect.tap(local, ({ web }) =>
    send('GET', `${web}/api/auth/get-session`).pipe(
      Effect.map(({ status }) => expect(status).toBe(200)),
      eventually,
    ),
  ),
  { timeout: 60_000 },
);

const PASSWORD = 'synthetic-password-1';
const Account = HttpClientResponse.schemaBodyJson(Schema.Struct({ user: Schema.Struct({ id: PersonId }) }));
/** An address nobody had, even on a preview tested before. */
const newEmail = (label: string) => `${label}-${Bun.randomUUIDv7()}@example.test`;

/** Someone new. The page of an `origin` is given a cookie, and the app a token. */
const signUp = Effect.fnUntraced(function* (at: string, email: string, origin?: string) {
  const response = yield* send('POST', `${at}/api/auth/sign-up/email`, {
    headers: origin === undefined ? {} : { origin },
    json: { email, password: PASSWORD, name: '' },
  });
  expect(response.status).toBe(200);
  const { user } = yield* Account(response);
  return {
    person: user.id,
    token: response.headers['set-auth-token'] ?? '',
    cookie: Cookies.toCookieHeader(response.cookies),
  };
});

const sockets = (headers: Readonly<Record<string, string>>) =>
  Layer.succeed(
    Socket.WebSocketConstructor,
    (address, protocols) => new WebSocket(address, { protocols, headers } as unknown as string[]),
  );

/** The journal as a page reaches it: its browser adds these to every request and every socket. */
const page = (at: string, headers: Readonly<Record<string, string>>) => {
  const http = HttpClient.HttpClient.pipe(
    Effect.map(HttpClient.mapRequest(HttpClientRequest.setHeaders(headers))),
    Layer.effect(HttpClient.HttpClient),
    Layer.provide(FetchHttpClient.layer),
  );
  return GloupsApi.client.pipe(
    Effect.provide(Domain.protocolWebSocket(`${at}/api`).pipe(Layer.provide([http, sockets(headers)]))),
  );
};

/** The journal as the app reaches it: its token goes inside each call, and on the socket of a live read. */
const phone = (at: string, token: string) => {
  const authorization = `Bearer ${token}`;
  const signed = RpcMiddleware.layerClient(Session, ({ next, request }) =>
    next({ ...request, headers: EffectHeaders.set(request.headers, 'authorization', authorization) }),
  );
  return GloupsApi.client.pipe(
    Effect.provide(
      Layer.merge(Domain.protocolWebSocket(`${at}/api`), signed).pipe(
        Layer.provide([FetchHttpClient.layer, sockets({ authorization })]),
      ),
    ),
  );
};
type Journal = Effect.Success<ReturnType<typeof page>>;

const TODAY = '2026-12-21';
const NOON = Date.UTC(2026, 11, 21, 12);

const figures = { kcal: 234, proteinG: 4, carbG: 50, fatG: 1, fiberG: 1, alcoholG: 0 };
const food = (name: string, alternatives = 0) => ({
  name,
  hidden: false,
  confidence: 1,
  portion: { quantity: 180, unit: 'g', grams: 180, ...figures },
  alternatives: Arr.makeBy(alternatives, () => ({ name, ...figures })),
});
const meal = (person: PersonId, mealId: string, items: ReturnType<typeof food>[]) => ({
  day: dayOf(person, TODAY),
  mealId,
  eatenAt: NOON,
  mealType: 'lunch' as const,
  source: 'manual' as const,
  title: 'Rice bowl',
  spread: 0,
  photos: [],
  items,
});
const sentence = (person: PersonId, text: string) => ({
  day: dayOf(person, TODAY),
  readingId: 'r-1',
  mealId: 'm-read',
  aim: { _tag: 'NewMeal' as const, evidence: { _tag: 'Words' as const, text, spoken: false } },
  eatenAt: NOON,
  language: 'en' as const,
});

/** The first state of someone's day that holds a meal, as an open screen is told of it. */
const firstMeal = (from: Journal, person: PersonId) =>
  from.DaySheet.watch(dayOf(person, TODAY)).pipe(
    Stream.filter(({ state }) => (state?.meals.length ?? 0) > 0),
    Stream.runHead,
    Effect.timeout('30 seconds'),
    Effect.map((found) => Option.flatMap(found, ({ state }) => Arr.head(state?.meals ?? []))),
    Effect.map(Option.getOrThrow),
  );

describe('the web', () => {
  run('shows its pages, and serves no other address of the API', () =>
    Effect.gen(function* () {
      const { web } = yield* stack;
      for (const path of ['/', '/sign-in', '/agents']) {
        const shown = yield* send('GET', `${web}${path}`);
        expect(shown.status).toBe(200);
        expect(shown.headers['content-type']).toContain('text/html');
      }
      const health = yield* send('GET', `${web}/healthz`);
      expect(health.headers['content-type']).toContain('text/html');
    }),
  );

  run('signs in, writes and follows on its own address, and its cookie is worth nothing from another', () =>
    Effect.gen(function* () {
      const { web } = yield* stack;
      const { cookie, person } = yield* signUp(web, newEmail('web'), web);
      const mine = yield* page(web, { cookie, origin: web });
      yield* mine.LogMeal(meal(person, 'm-1', [food('Rice')]));
      const seen = yield* firstMeal(mine, person);
      expect(seen.title).toBe('Rice bowl');

      const agents = yield* send('GET', `${web}/api/me/agents`, { headers: { cookie } });
      expect(agents.status).toBe(200);
      yield* Effect.map(agents.json, (list) => expect(list).toEqual([]));

      const theirs = yield* page(web, { cookie, origin: 'https://elsewhere.example' });
      const written = yield* theirs.LogMeal(meal(person, 'm-2', [food('Rice')])).pipe(Effect.flip);
      expect(written).toMatchObject({ _tag: 'Unauthorized' });
      const read = yield* theirs.DaySheet.watch(dayOf(person, TODAY)).pipe(
        Stream.runHead,
        Effect.flip,
        Effect.timeout('30 seconds'),
      );
      expect(read).toMatchObject({ _tag: 'Unauthorized' });
    }),
  );
});

describe('the app', () => {
  run('has a sentence read, meals written and a question answered while it watches', () =>
    Effect.gen(function* () {
      const { api } = yield* stack;
      const { person, token } = yield* signUp(api, newEmail('app'));
      const app = yield* phone(api, token);

      yield* app.AskEstimate(sentence(person, 'a bowl of rice'));
      const read = yield* firstMeal(app, person);
      expect(read).toMatchObject({ id: 'm-read', model: 'scripted' });

      const written = KitchenRunId.make(`${person}.run-1`);
      const turn = turnOf(person, 'one');
      const slot = { date: '2026-12-22', mealType: 'dinner' as const };
      yield* app.AskKitchen({ run: written, language: 'en', wish: { _tag: 'Week', slots: [slot] } });
      yield* app.AskCoach({ turn, message: 'How was my week?', language: 'en' });
      yield* app.KitchenRunSheet.get(written).pipe(
        Effect.map((sheet) => expect(sheet).toMatchObject({ status: 'done' })),
        eventually,
      );
      yield* app.CoachTurnSheet.get(turn).pipe(
        Effect.map((sheet) => expect(sheet).toMatchObject({ status: 'answered' })),
        eventually,
      );
    }),
  );

  run('may send the largest meal there is, and nothing much larger', () =>
    Effect.gen(function* () {
      const { api } = yield* stack;
      const { person, token } = yield* signUp(api, newEmail('large'));
      const app = yield* phone(api, token);
      // Every food of a full meal, with as many alternatives as there may be and names of full length.
      const items = Arr.makeBy(100, () => food(Str.repeat('r', 200), 10));
      yield* app.LogMeal(meal(person, 'm-large', items));
      const kept = yield* firstMeal(app, person);
      expect(kept.items).toHaveLength(100);

      const refused = yield* send('POST', `${api}/api`, { json: { filler: Str.repeat('x', 1_100_000) } });
      expect(refused.status).toBe(413);
    }),
  );
});

describe('each door', () => {
  run('answers at its own address, and nothing else does', () =>
    Effect.gen(function* () {
      const { api } = yield* stack;
      const doors = [
        ['GET', '/healthz', 200],
        ['HEAD', '/healthz', 200],
        ['GET', '/privacy', 302],
        ['HEAD', '/privacy', 302],
        ['GET', '/.well-known/oauth-protected-resource/mcp', 200],
        ['GET', '/api/auth/get-session', 200],
        ['GET', '/api/me/agents', 401],
        ['POST', '/mcp', 401],
        ['POST', '/billing/webhook', 401],
        ['GET', '/catalog/offline/catalog.sqlite?country=fr', 401],
        ['POST', '/meals', 503],
      ] as const;
      const answers = yield* Effect.forEach(
        doors,
        ([method, path]) => Effect.map(send(method, `${api}${path}`), ({ status }) => [method, path, status]),
        { concurrency: 1 },
      );
      expect(answers).toEqual(Arr.map(doors, (door) => [...door]));
    }),
  );

  run('sends an agent to the web to be let in', () =>
    Effect.gen(function* () {
      const { api, web } = yield* stack;
      const redirect = 'http://127.0.0.1:8976/callback';
      const registered = yield* send('POST', `${api}/api/auth/oauth2/register`, {
        json: {
          client_name: 'Synthetic agent',
          redirect_uris: [redirect],
          token_endpoint_auth_method: 'none',
          grant_types: ['authorization_code', 'refresh_token'],
          response_types: ['code'],
        },
      });
      const { client_id } = yield* HttpClientResponse.schemaBodyJson(Schema.Struct({ client_id: Schema.String }))(
        registered,
      );
      const asked = new URLSearchParams({
        response_type: 'code',
        client_id,
        redirect_uri: redirect,
        scope: 'meals:read',
        state: 'synthetic',
        code_challenge: Str.repeat('a', 43),
        code_challenge_method: 'S256',
        resource: new URL('/mcp', api).href,
      });
      const sent = yield* send('GET', `${api}/api/auth/oauth2/authorize?${asked.toString()}`);
      expect(sent.headers['location']).toStartWith(new URL('/sign-in', web).href);
    }),
  );
});

runHere('nothing a person says or keeps leaves with the telemetry', () =>
  Effect.gen(function* () {
    const { api, web } = yield* stack;
    const MARK = 'synthetic-marked';
    const { cookie, person } = yield* signUp(web, `${MARK}@example.test`, web);
    const marked = yield* page(web, { cookie, origin: web });
    yield* marked.LogMeal(meal(person, `${MARK}-meal`, [food(`${MARK} rice`)]));
    yield* marked.AskEstimate(sentence(person, `${MARK} soup`));
    const turn = turnOf(person, 'marked');
    yield* marked.AskCoach({ turn, message: `${MARK} question`, language: 'en' });
    yield* marked.CoachTurnSheet.get(turn).pipe(
      Effect.map((sheet) => expect(sheet).toMatchObject({ status: 'answered' })),
      eventually,
    );
    const photo = yield* send('PUT', `${api}/media/photos/${MARK}/0`, {
      headers: { cookie, origin: web },
      jpeg: `${MARK} photo`,
    });
    expect(photo.status).toBe(200);
    yield* send('POST', `${api}/mcp`, { headers: { authorization: `Bearer ${MARK}-token` }, json: { said: MARK } });
    yield* send('GET', `${api}/nowhere/${MARK}?q=${MARK}`);

    yield* eventually(
      Effect.sync(() => {
        const spans = spansOf(received);
        const names = Arr.map(spans, ({ name }) => name);
        expect(names).toEqual(expect.arrayContaining(['Domain.policy ReadingPlate', 'Domain.policy AnsweringCoach']));
        // One command is one trace, and it starts at the API.
        const asked = Arr.findFirst(spans, ({ name }) => name === 'Domain.policy ReadingPlate');
        const trace = Arr.filter(spans, ({ traceId }) => traceId === Option.getOrThrow(asked).traceId);
        const known = new Set(Arr.map(trace, ({ spanId }) => spanId));
        const roots = Arr.filter(trace, ({ parentSpanId }) => parentSpanId === undefined || !known.has(parentSpanId));
        expect(Arr.map(roots, ({ name, parentSpanId }) => [name, parentSpanId])).toEqual([['POST', undefined]]);
      }),
    );
    const exported = Arr.join(
      Arr.map(received, ({ body }) => Buffer.from(body).toString('latin1')),
      '\n',
    );
    const said = Arr.join(printed, '\n');
    for (const secret of [MARK, person, cookie]) {
      expect(exported).not.toContain(secret);
      expect(said).not.toContain(secret);
    }
    const attributes = Arr.flatMap([...spansOf(received), ...linesOf(received)], (one) => one.attributes);
    expect(Arr.filter(attributes, ({ key }) => !KEPT_ATTRIBUTES.has(key))).toEqual([]);
  }),
);

const deployApi = (stage: string, env: Readonly<Record<string, string>>) =>
  Effect.acquireRelease(deploy(ApiStack, { stage }).pipe(configured({ BETTER_AUTH_SECRET, ...env })), () =>
    Effect.ignore(destroy(ApiStack, { stage })),
  );

runHere('a rehearsal of production asks the real model, and corrects it by the food table', () =>
  Effect.gen(function* () {
    const { api } = yield* deployApi('staging', {
      GLOUPS_AI_PROVIDER: 'anthropic',
      ANTHROPIC_API_KEY: 'synthetic-model-key',
      ANTHROPIC_API_URL: `http://127.0.0.1:${model.port}`,
    });
    const { person, token } = yield* signUp(api, newEmail('real'));
    const app = yield* phone(api, token);
    yield* app.AskEstimate(sentence(person, 'some white rice'));
    const read = yield* firstMeal(app, person);
    expect(read).toMatchObject({ title: 'Rice', items: [{ name: 'White rice', portion: { kcal: 290 } }] });
    expect(askedOfModel).toEqual(['synthetic-model-key']);
  }),
);

for (const [cutover, secret] of [
  ['off', {}],
  ['importing', { GLOUPS_IMPORT_SECRET: 'synthetic-import' }],
] as const) {
  runHere(`while the cutover is ${cutover}, nobody signs up, reads or writes`, () =>
    Effect.gen(function* () {
      const { api } = yield* deployApi(`staging-${cutover}`, { GLOUPS_CUTOVER: cutover, ...secret });
      const healthy = yield* send('GET', `${api}/healthz`);
      expect(healthy.status).toBe(200);
      for (const [method, path] of [
        ['POST', '/api/auth/sign-up/email'],
        ['POST', '/api'],
        ['POST', '/api/telemetry/mobile'],
        ['POST', '/mcp'],
        ['POST', '/billing/webhook'],
        ['GET', '/.well-known/oauth-protected-resource'],
        ['GET', '/'],
      ] as const) {
        const refused = yield* send(method, `${api}${path}`, method === 'GET' ? {} : { json: {} });
        expect([path, refused.status, refused.headers['retry-after']]).toEqual([path, 503, '300']);
      }
    }),
  );
}
