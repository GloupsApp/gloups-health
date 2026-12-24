import { afterAll as afterAllTests, expect, spyOn } from 'bun:test';
import * as Axiom from '@alchemy.run/axiom';
import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Domain from '@alchemy.run/domain';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import * as Test from '@alchemy.run/test/Bun';
import { PersonId } from '@gloups/domain/Person.id';
import { Session } from '@gloups/domain/Session.middleware';
import * as Alchemy from 'alchemy';
import * as Provider from 'alchemy/Provider';
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  Layer,
  Option,
  Record as Rec,
  Redacted,
  Schedule,
  Schema,
  Stream,
  String as Str,
  Tracer,
} from 'effect';
import {
  FetchHttpClient,
  Headers as EffectHeaders,
  HttpClient,
  HttpClientRequest,
  HttpClientResponse,
} from 'effect/http';
import type { OtlpTracer } from 'effect/observability';
import { RpcMiddleware } from 'effect/rpc';
import * as Socket from 'effect/socket/Socket';
import { KEPT_ATTRIBUTES, KEPT_LABELS } from '../../src/Telemetry/PrivateTelemetry.ts';
import { ProbeApi } from './telemetry.model.ts';
import { linesOf, pointsOf, type Received, spansOf, valueOf } from './telemetry.otlp.ts';
import TelemetryProbe from './telemetry.worker.ts';

/** In everything the test sends: an address, a password, a note, a photo, an agent's words, a query. */
const MARK = 'synthetic-secret';
const WEIGHT = 71.37;
const CHOSEN_TRACE = Str.repeat('a', 32);

// Awaited up here: `Test.make` closes what it opened before any hook that an `await` below it puts off.
const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const APPLE_PRIVATE_KEY = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64');

/** What each stage sent. They run at once, and a policy that fails is tried for as long as its stage runs. */
const received: Received[] = [];
const fromPreview: Received[] = [];
const collector = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch: (request) =>
    request.arrayBuffer().then((bytes) => {
      const { pathname } = new URL(request.url);
      const preview = Str.startsWith(pathname, '/preview');
      const path = Str.replace(pathname, '/preview', '');
      (preview ? fromPreview : received).push({ path, headers: request.headers, body: new Uint8Array(bytes) });
      return Response.json({});
    }),
});
const collectorUrl = `http://127.0.0.1:${collector.port}`;

/** What the Worker's process prints comes out of this one. */
const printed: string[] = [];
const listeners = Arr.map(['log', 'info', 'warn', 'error', 'debug'] as const, (level) =>
  spyOn(console, level).mockImplementation((...words: unknown[]) => {
    printed.push(Bun.inspect(words));
  }),
);
afterAllTests(() => {
  for (const listener of listeners) listener.mockRestore();
  return collector.stop(true);
});

/** Stands where production's collector does, so the test takes production's way out. */
const AxiomStub = Layer.effect(Axiom.Providers, Provider.collection([Axiom.Dataset, Axiom.ApiToken])).pipe(
  Layer.provide([
    Provider.succeed(Axiom.Dataset, {
      reconcile: ({ news }) =>
        Effect.succeed({
          id: news.name,
          name: news.name,
          kind: news.kind ?? '',
          description: '',
          created: '',
          edgeDeployment: '',
          edgeDeploymentUrl: collectorUrl,
          apiBaseUrl: collectorUrl,
          otelEndpoint: collectorUrl,
          otelTracesEndpoint: `${collectorUrl}/v1/traces`,
          otelLogsEndpoint: `${collectorUrl}/v1/logs`,
          otelMetricsEndpoint: `${collectorUrl}/v1/metrics`,
          otelHeaders: { 'x-synthetic-dataset': news.name },
        }),
      delete: () => Effect.void,
    }),
    Provider.succeed(Axiom.ApiToken, {
      reconcile: ({ news }) =>
        Effect.succeed({
          id: 'synthetic',
          name: news.name,
          datasetCapabilities: news.datasetCapabilities ?? {},
          orgCapabilities: {},
          token: Redacted.make('synthetic-ingest-token'),
        }),
      delete: () => Effect.void,
    }),
  ]),
);

const Stack = Alchemy.Stack(
  'TelemetryProbe',
  {
    providers: Layer.mergeAll(Cloudflare.providers(), DomainCloudflare.providers(), AxiomStub),
    state: Alchemy.inMemoryState(),
  },
  Effect.gen(function* () {
    const { url } = yield* TelemetryProbe;
    return { url: url.as<string>() };
  }),
);

const { test, beforeAll, afterAll, deploy, destroy } = Test.make({
  providers: Layer.mergeAll(Cloudflare.providers(), DomainCloudflare.providers(), AxiomStub),
  state: Alchemy.inMemoryState(),
  dev: true,
});

/** Nothing here opens anything: production refuses to deploy without them. */
const env = {
  BETTER_AUTH_SECRET: 'synthetic-auth-key-synthetic-auth-key-01',
  ANTHROPIC_API_KEY: 'synthetic',
  GOOGLE_CLIENT_IDS: 'synthetic',
  GOOGLE_CLIENT_SECRET: 'synthetic',
  APPLE_AUDIENCES: 'synthetic',
  APPLE_WEB_SERVICE_ID: 'synthetic',
  APPLE_TEAM_ID: 'synthetic',
  APPLE_KEY_ID: 'synthetic',
  // Production also refuses to deploy with one that cannot sign.
  APPLE_PRIVATE_KEY,
  REVENUECAT_API_KEY: 'synthetic',
  REVENUECAT_PROJECT_ID: 'synthetic',
  REVENUECAT_WEBHOOK_SECRET: 'synthetic',
};
const stack = beforeAll(
  deploy(Stack, { stage: 'prod' }).pipe(
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env })),
  ),
  { timeout: 180_000 },
);
// Production's accounts are not to be deleted, by this or by anyone's slip. What ran stops all the same.
afterAll(
  destroy(Stack, { stage: 'prod' }).pipe(
    Effect.flip,
    Effect.map((refusal) => expect(String(refusal)).toContain("Refusing to delete 'AccountsDb'")),
  ),
);

const callerHeaders = {
  traceparent: `00-${CHOSEN_TRACE}-${Str.repeat('b', 16)}-00`,
  'user-agent': `${MARK}-phone`,
  'x-forwarded-for': '203.0.113.7',
};
/** Sends a request that brings the caller's own trace, which the client would otherwise replace. */
const send = (request: HttpClientRequest.HttpClientRequest) =>
  request.pipe(
    HttpClientRequest.setHeaders(callerHeaders),
    HttpClient.execute,
    Effect.provideService(HttpClient.TracerPropagationEnabled, false),
    Effect.provide(FetchHttpClient.layer),
  );
const sendJson = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  HttpClientRequest.post(url, { headers }).pipe(HttpClientRequest.bodyJsonUnsafe(body), send);

const SignedUp = Schema.Struct({ user: Schema.Struct({ id: PersonId }) });

const signUp = Effect.fnUntraced(function* (url: string) {
  const response = yield* sendJson(`${url}/api/auth/sign-up/email`, {
    email: `${MARK}@example.test`,
    password: `${MARK}-password`,
    name: `${MARK} name`,
  });
  expect(response.status).toBe(200);
  const { user } = yield* HttpClientResponse.schemaBodyJson(SignedUp)(response);
  return { person: user.id, token: response.headers['set-auth-token'] ?? '' };
});

/** The app's own client, which carries its token on calls and on live reads. */
const appClient = (url: string, token: string) => {
  const authorization = `Bearer ${token}`;
  const sockets = Layer.succeed(
    Socket.WebSocketConstructor,
    (address, protocols) => new WebSocket(address, { protocols, headers: { authorization } } as unknown as string[]),
  );
  const signed = RpcMiddleware.layerClient(Session, ({ request, next }) =>
    next({ ...request, headers: EffectHeaders.set(request.headers, 'authorization', authorization) }),
  );
  return ProbeApi.client.pipe(
    Effect.provide(
      Layer.merge(Domain.protocolWebSocket(`${url}/api/journal`), signed).pipe(
        Layer.provide([FetchHttpClient.layer, sockets]),
      ),
    ),
  );
};

/** A live read is named in its address, and Domain traces that name before it finds there is none like it. */
const openUnknownRead = (url: string) =>
  Effect.callback<void>((resume) => {
    const read = new URLSearchParams({ read: `{"id":1,"tag":"${MARK} words","payload":null}` });
    const socket = new WebSocket(`${Str.replace(url, 'http', 'ws')}/api/journal?${read}`);
    socket.addEventListener('close', () => resume(Effect.void));
  });

/** Calls an agent's tool, as one session of its protocol. */
const callTool = Effect.fnUntraced(function* (url: string, args: unknown) {
  const accept = { accept: 'application/json, text/event-stream' };
  const opened = yield* sendJson(
    `${url}/mcp`,
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: MARK, version: '1' } },
    },
    accept,
  );
  const session = {
    ...accept,
    'mcp-session-id': opened.headers['mcp-session-id'] ?? '',
    'mcp-protocol-version': '2025-11-25',
  };
  yield* sendJson(`${url}/mcp`, { jsonrpc: '2.0', method: 'notifications/initialized' }, session);
  const answer = yield* sendJson(
    `${url}/mcp`,
    {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'add_note', arguments: args, _meta: { traceparent: callerHeaders.traceparent } },
    },
    session,
  );
  return yield* answer.text;
});

/** The names in a span's trace, once every span there but the request itself has its parent beside it. */
function namesFrom(spans: readonly OtlpTracer.OtlpSpan[], one: OtlpTracer.OtlpSpan | undefined) {
  const trace = Arr.filter(spans, ({ traceId }) => traceId === one?.traceId);
  const ids = new Set(Arr.map(trace, ({ spanId }) => spanId));
  const roots = Arr.filter(trace, ({ parentSpanId }) => parentSpanId === undefined || !ids.has(parentSpanId));
  expect(Arr.map(roots, ({ name, parentSpanId }) => ({ name, parentSpanId }))).toEqual([
    { name: 'POST', parentSpanId: undefined },
  ]);
  return Arr.map(trace, ({ name }) => name);
}

const eventually = <A, E>(check: Effect.Effect<A, E>) =>
  check.pipe(Effect.retry({ schedule: Schedule.spaced('200 millis'), times: 100 }));

test(
  'nothing a person sends leaves the Worker, and what leaves tells what happened',
  Effect.gen(function* () {
    const { url } = yield* stack;
    const { person, token } = yield* signUp(url);
    const app = yield* appClient(url, token);

    // The app asks for a trace of its own, as an attacker would.
    const chosen = Tracer.externalSpan({ traceId: CHOSEN_TRACE, spanId: Str.repeat('b', 16), sampled: true });
    yield* Effect.gen(function* () {
      yield* app.AddNote({ person, text: `${MARK} note`, kg: WEIGHT });
      const live = yield* app.Notes.watch(person).pipe(
        Stream.filter(({ state }) => (state?.texts.length ?? 0) > 0),
        Stream.runHead,
        Effect.timeout('30 seconds'),
      );
      expect(Option.isSome(live)).toBe(true);
      const refused = yield* app.Notes.get(PersonId.make(`${MARK}-stranger`)).pipe(Effect.flip);
      expect(refused._tag).toBe('NotYours');
    }).pipe(Effect.withParentSpan(chosen));

    const answer = yield* callTool(url, { person, text: `${MARK} from an agent` });
    expect(answer).toContain('added');
    const photo = yield* HttpClientRequest.put(`${url}/media/photos/${MARK}/0?note=${MARK}`).pipe(
      HttpClientRequest.bodyText(`${MARK} photo`, 'image/jpeg'),
      send,
    );
    expect(photo.status).toBe(204);
    const event = {
      name: 'screen',
      operation: 'meal',
      outcome: 'success',
      platform: 'ios',
      release: '1.2.3',
      timestamp: '2026-11-06T10:00:00.000Z',
      weightKg: WEIGHT,
      note: MARK,
    };
    const reported = yield* sendJson(`${url}/api/telemetry/mobile`, { events: [event] });
    expect(reported.status).toBe(202);
    const nowhere = yield* send(HttpClientRequest.get(`${url}/nowhere/${MARK}?q=${MARK}`));
    expect(nowhere.status).toBe(404);
    yield* openUnknownRead(url);
    yield* send(HttpClientRequest.get(`${url}/console`));

    // The policy fails in its Durable Object, is tried again, and says so.
    yield* eventually(
      Effect.sync(() => {
        const spans = spansOf(received);
        const [command, byAgent] = Arr.filter(spans, ({ name }) => name === 'Domain.decide Diary.AddNote');
        expect(namesFrom(spans, command)).toEqual(
          expect.arrayContaining([
            'POST',
            'AddNote',
            'Domain.send Diary.AddNote',
            'Domain.decide Diary.AddNote',
            'Domain.view Notes',
            'Domain.policy Printing',
            'Domain.external Printer.print',
          ]),
        );
        expect(namesFrom(spans, byAgent)).toEqual(expect.arrayContaining(['POST', 'tools/call add_note']));
        // The one that opened, and the one that could not.
        expect(Arr.filter(spans, ({ name }) => name === 'Domain.read').length).toBeGreaterThanOrEqual(2);
        expect(Arr.map(linesOf(received), ({ severityText }) => severityText)).toContain('Error');
        expect(Arr.join(printed, '\n')).toContain('heard from the console');
      }).pipe(Effect.sandbox),
    );

    const rows = yield* send(HttpClientRequest.get(`${url}/rows`));
    const stored = yield* rows.text;
    expect(stored).toBe('[{"indexes":["ios"],"blobs":["screen","meal","success","ios","1.2.3"],"doubles":[1,0]}]');

    const exported = Arr.join(
      Arr.map(received, ({ body }) => Buffer.from(body).toString('latin1')),
      '\n',
    );
    const console_ = Arr.join(printed, '\n');
    for (const secret of [MARK, String(WEIGHT), person, token, '203.0.113.7', CHOSEN_TRACE, 'no paper']) {
      expect(exported).not.toContain(secret);
      expect(console_).not.toContain(secret);
    }

    const spans = spansOf(received);
    const lines = linesOf(received);
    const points = pointsOf(received);
    const attributes = Arr.flatMap([...spans, ...lines], (one) => one.attributes);
    expect(Arr.filter(attributes, ({ key }) => !KEPT_ATTRIBUTES.has(key))).toEqual([]);
    expect(Arr.filter(lines, ({ body }) => body !== undefined)).toEqual([]);
    const labels = Arr.flatMap(points, (point) => Rec.keys(point.labels));
    expect(Arr.filter(labels, (label) => !KEPT_LABELS.has(label))).toEqual([]);
    expect(Arr.map(points, ({ name }) => name)).toEqual(
      expect.arrayContaining(['domain.commands', 'gloups_api_http_requests_total', 'gloups_mobile_events_total']),
    );
    expect(Arr.map(points, (point) => point.labels.route)).toContain('/media/photos/:mealId/:position');
    // Each counts what one event did.
    expect(Arr.filter(points, ({ delta }) => !delta)).toEqual([]);
    const commands = Arr.filter(points, ({ name }) => name === 'domain.commands');
    expect(commands).toEqual(Arr.map(commands, (point) => ({ ...point, value: 1 })));

    const sentTo = (path: string) => Arr.filter(received, (one) => one.path === path);
    for (const signal of ['traces', 'logs', 'metrics']) {
      const sent = Arr.map(
        sentTo(`/v1/${signal}`),
        ({ headers }) => `${headers.get('authorization')} ${headers.get('x-synthetic-dataset')}`,
      );
      expect(new Set(sent)).toEqual(new Set([`Bearer synthetic-ingest-token gloups-prod-${signal}`]));
    }
  }).pipe(Effect.scoped),
  { timeout: 120_000 },
);

test(
  'a stage that names a collector of its own exports there',
  Effect.gen(function* () {
    const preview = { ...env, GLOUPS_TELEMETRY_URL: `${collectorUrl}/preview` };
    const { url } = yield* deploy(Stack, { stage: 'pr-7' }).pipe(
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env: preview })),
    );
    yield* send(HttpClientRequest.get(`${url}/rows`));
    // Better Auth answers this itself, and says why only to its logger.
    const body = { email: `${MARK}@example.test`, password: `${MARK}-password` };
    const elsewhere = { origin: 'https://elsewhere.example' };
    const refused = yield* sendJson(`${url}/api/auth/sign-in/email`, body, elsewhere);
    expect(refused.status).toBe(403);
    yield* eventually(
      Effect.sync(() => {
        expect(Arr.map(spansOf(fromPreview), ({ attributes }) => valueOf('http.route')(attributes))).toContain('/rows');
        const errors = Arr.filter(linesOf(fromPreview), ({ severityText }) => severityText === 'Error');
        expect(Arr.map(errors, ({ attributes }) => valueOf('gloups.operation')(attributes))).toContain('sign_in');
        expect(Arr.filter(fromPreview, ({ headers }) => headers.has('authorization'))).toEqual([]);
      }).pipe(Effect.sandbox),
    );
    yield* destroy(Stack, { stage: 'pr-7' });
  }),
  { timeout: 120_000 },
);
