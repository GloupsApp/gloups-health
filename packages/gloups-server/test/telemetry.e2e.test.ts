import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import type * as Cloudflare from '@alchemy.run/cloudflare';
import { Array as Arr, Effect, Option, pipe, String as Str } from 'effect';
import { SecureRandom } from 'effect/crypto';
import { FetchHttpClient, HttpClient, HttpClientRequest } from 'effect/http';
import { PrometheusMetrics } from 'effect/observability';
import { analyticsEngineMobileEventSinkLayer } from '../src/observability/analytics-engine-mobile-events';
import { MobileEventsNotStored } from '../src/observability/mobile-events';
import { fromJson, toJson } from '../src/shared/domain/json';
import { AgentStub } from './agent-stub';
import { request } from './http';
import { SYNTHETIC_PASSWORD, emailFor, signInAs } from './sign-in';
import { startTestApi, type TestApi } from './test-api';

const KEPT_ATTRIBUTES = new Set([
  'db.operation.name',
  'db.system.name',
  'dependency.finish_reason',
  'dependency.name',
  'dependency.operation',
  'dependency.outcome',
  'dependency.provider',
  'effect.fiber.interrupted',
  'error.type',
  'gen_ai.usage.input_tokens',
  'gen_ai.usage.output_tokens',
  'gloups.operation',
  'gloups.outcome',
  'http.request.method',
  'http.response.status_code',
  'http.route',
]);
const SECRET = /SYNTHETICSECRET|64\.25|71\.37|eyJ/;

interface OtlpEvent {
  name: string;
  attributes: { key: string; value: { stringValue?: string } }[];
}

interface OtlpBatch {
  resourceSpans: {
    resource: { attributes: { key: string; value: { stringValue?: string } }[] };
    scopeSpans: {
      spans: {
        name: string;
        traceId: string;
        attributes: { key: string; value: { stringValue?: string } }[];
        events: OtlpEvent[];
      }[];
    }[];
  }[];
}

const readMetrics = () => PrometheusMetrics.format();

/** The lines of a Prometheus text that start with a prefix. */
const linesOf = (metrics: string, prefix: string) => pipe(metrics, Str.split('\n'), Arr.filter(Str.startsWith(prefix)));

describe('telemetry', () => {
  const bodies: string[] = [];
  const lines: string[] = [];
  let collector: ReturnType<typeof Bun.serve>;
  let api: TestApi;
  let log: ReturnType<typeof spyOn>;

  /** Every span the collector received. */
  const spans = () =>
    Effect.forEach(bodies, (body) => fromJson(body), { concurrency: 1 }).pipe(
      Effect.map(
        Arr.flatMap((batch) =>
          Arr.flatMap((batch as OtlpBatch).resourceSpans, (one) => Arr.flatMap(one.scopeSpans, (scope) => scope.spans)),
        ),
      ),
    );
  type Span = Effect.Success<ReturnType<typeof spans>>[number];
  const hasAttribute = (span: Span, name: string) => Arr.some(span.attributes, ({ key }) => key === name);
  const attributeKeys = (exported: readonly Span[]) =>
    new Set(Arr.flatMap(exported, (span) => Arr.map(span.attributes, ({ key }) => key)));
  /** The finish reason the call that has one carries. */
  const finishReason = (exported: readonly Span[]) =>
    pipe(
      Arr.findFirst(exported, (span) => hasAttribute(span, 'dependency.finish_reason')),
      Option.flatMap((call) => Arr.findFirst(call.attributes, ({ key }) => key === 'dependency.finish_reason')),
      Option.getOrUndefined,
    );

  beforeEach(() => {
    bodies.length = 0;
    lines.length = 0;
    collector = Bun.serve({
      port: 0,
      fetch: (incoming) =>
        Effect.runPromise(
          Effect.promise(() => incoming.text()).pipe(
            Effect.map((body) => {
              bodies.push(body);
              return new Response('{}');
            }),
          ),
        ),
    });
    log = spyOn(console, 'log').mockImplementation((line: unknown) => {
      lines.push(String(line));
    });
    const agent = new AgentStub();
    agent.reply = 'SYNTHETICSECRET reply';
    return Effect.runPromise(
      Effect.gen(function* () {
        api = yield* Effect.promise(() =>
          startTestApi(agent, {
            OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `http://127.0.0.1:${collector.port}/v1/traces`,
            RELEASE_REVISION: 'synthetic-release',
          }),
        );
      }),
    );
  });

  afterEach(() =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* Effect.promise(() => api.close());
        log.mockRestore();
        yield* Effect.promise(() => collector.stop(true));
      }),
    ),
  );

  const exercise = Effect.fnUntraced(function* () {
    // Addresses are kept in lower case, so the marked password is what proves sign-in leaks nothing.
    const session = yield* Effect.promise(() =>
      signInAs(api.url, 'synthetic-secret-install', 'SYNTHETICSECRET-password'),
    );
    const auth = { authorization: `Bearer ${session.body.accessToken}` };
    yield* Effect.promise(() =>
      request(api.url).put('/profile').set(auth).send({
        sex: 'female',
        birthYear: 1990,
        heightCm: 170,
        weightKg: 64.25,
        activityLevel: 'light',
        goal: 'lose',
        rateKgPerWeek: 0.5,
      }),
    );
    yield* Effect.promise(() =>
      request(api.url).post('/analysis/text').set(auth).send({ text: 'SYNTHETICSECRET meal' }),
    );
    yield* Effect.promise(() => request(api.url).get('/foods?q=SYNTHETICSECRET').set(auth));
    yield* Effect.promise(() => request(api.url).post('/health/weight').set(auth).send({ kg: 71.37 }));
    yield* Effect.promise(() =>
      request(api.url).post('/coach/messages').set(auth).send({ text: 'SYNTHETICSECRET question' }),
    );
    yield* Effect.promise(() => request(api.url).get('/nowhere?secret=SYNTHETICSECRET').set(auth));
    yield* Effect.promise(() => request(api.url).get('/me').set({ authorization: 'Bearer SYNTHETICSECRET' }));
    return auth;
  });

  it('exports only what is listed, and no health data', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* exercise();
        yield* Effect.promise(() => api.close());

        const exported = yield* spans();
        expect(exported.length).toBeGreaterThan(5);
        const keys = attributeKeys(exported);
        expect(Arr.filter([...keys], (key) => !KEPT_ATTRIBUTES.has(key))).toEqual([]);
        const exceptions = Arr.flatMap(exported, (span) => span.events);
        expect(exceptions.length).toBeGreaterThan(0);
        for (const { name, attributes } of exceptions) {
          expect(name).toBe('exception');
          const kinds = Arr.map(attributes, ({ value }) =>
            value.stringValue === undefined ? undefined : Str.split(value.stringValue, ':')[0],
          );
          expect(new Set(kinds).size).toBe(1);
        }
        expect(Arr.join(bodies, '\n')).not.toMatch(SECRET);
      }),
    ));

  it('describes the service in every batch', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* Effect.promise(() => signInAs(api.url, 'synthetic-install'));
        yield* Effect.promise(() => api.close());

        const first = (yield* fromJson(bodies[0] ?? '{}')) as OtlpBatch;
        const attributes = first.resourceSpans[0]?.resource.attributes ?? [];
        const value = (key: string) =>
          pipe(
            Arr.findFirst(attributes, (one) => one.key === key),
            Option.map((one) => one.value.stringValue),
            Option.getOrUndefined,
          );
        expect(value('service.name')).toBe('gloups-api');
        expect(value('service.version')).toBe('synthetic-release');
        expect(value('deployment.environment.name')).toBe('test');
      }),
    ));

  it('ignores the trace a client asks for', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const chosen = Str.repeat('a', 32);
        const body = yield* toJson({
          email: emailFor(SecureRandom.uuidV4Unsafe()),
          password: SYNTHETIC_PASSWORD,
          name: '',
        });
        // Without propagation: the client would replace this header with its own.
        const answer = yield* HttpClient.execute(
          HttpClientRequest.post(`${api.url}/api/auth/sign-up/email`).pipe(
            HttpClientRequest.setHeader('traceparent', `00-${chosen}-${Str.repeat('b', 16)}-01`),
            HttpClientRequest.bodyText(body, 'application/json'),
          ),
        ).pipe(
          Effect.provideService(HttpClient.TracerPropagationEnabled, false),
          Effect.provide(FetchHttpClient.layer),
        );
        expect(answer.status).toBe(200);
        yield* Effect.promise(() => api.close());

        const exported = yield* spans();
        expect(exported.length).toBeGreaterThan(0);
        expect(Arr.map(exported, (span) => span.traceId)).not.toContain(chosen);
      }),
    ));

  it('logs one line per request, by route, with nothing the collector would drop', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* exercise();

        const parsed = yield* Effect.forEach(
          Arr.filter(lines, Str.startsWith('{')),
          (line) => fromJson(line).pipe(Effect.map((value) => value as Record<string, unknown>)),
          { concurrency: 1 },
        );
        const completed = Arr.filter(parsed, (line) => line.event === 'HTTP_COMPLETED');
        expect(Arr.map(completed, (line) => line.route)).toContain('/foods');
        const signedIn = Arr.findFirst(
          completed,
          (line) => Str.startsWith(String(line.route), '/api/auth/sign-') && line.status_code === 200,
        ).pipe(Option.getOrUndefined);
        expect(signedIn).toMatchObject({
          observability: true,
          service: 'gloups-api',
          environment: 'test',
          release: 'synthetic-release',
          method: 'POST',
        });
        expect(Arr.join(lines, '\n')).not.toMatch(SECRET);
      }),
    ));

  it('records HTTP metrics labelled by route without leaking secrets', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        yield* exercise();

        const metrics = yield* readMetrics();
        expect(metrics).toContain('gloups_api_http_requests_total{');
        expect(metrics).toMatch(/route="\/api\/auth\/sign-(up|in)\/email"/);
        expect(metrics).toContain('gloups_api_http_request_duration_seconds_bucket{');
        expect(metrics).not.toMatch(SECRET);
        yield* Effect.promise(() => request(api.url).get('/metrics').expect(404));
      }),
    ));

  describe('around the real model adapter', () => {
    const seen: Headers[] = [];
    let status = 200;
    let ended = true;
    let provider: ReturnType<typeof Bun.serve>;

    const event = (type: string, data: Record<string, unknown>) =>
      Effect.map(toJson({ type, ...data }), (json) => `event: ${type}\ndata: ${json}\n\n`);
    const usage = { input_tokens: 10, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
    let said = '';
    let close = '';
    const answerParts = Effect.all(
      [
        event('message_start', {
          message: {
            id: 'msg_stub',
            type: 'message',
            role: 'assistant',
            model: 'stub',
            content: [],
            stop_reason: null,
            stop_sequence: null,
            usage,
          },
        }),
        event('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }),
        event('content_block_delta', {
          index: 0,
          delta: { type: 'text_delta', text: '{"title":"SYNTHETICSECRET"}' },
        }),
        event('content_block_stop', { index: 0 }),
      ],
      { concurrency: 1 },
    ).pipe(Effect.map(Arr.join('')));
    // The reason an answer ended and what it used both arrive at its close.
    const closeParts = Effect.all(
      [
        event('message_delta', {
          delta: { stop_reason: 'end_turn', stop_sequence: null },
          usage: { output_tokens: 5 },
        }),
        event('message_stop', {}),
      ],
      { concurrency: 1 },
    ).pipe(Effect.map(Arr.join('')));

    beforeEach(() =>
      Effect.runPromise(
        Effect.gen(function* () {
          said = yield* answerParts;
          close = yield* closeParts;
          seen.length = 0;
          status = 200;
          ended = true;
          provider = Bun.serve({
            port: 0,
            hostname: '127.0.0.1',
            fetch(incoming) {
              seen.push(incoming.headers);
              if (status !== 200) {
                return Response.json({ error: { message: 'SYNTHETICSECRET refused' } }, { status });
              }
              return new Response(ended ? `${said}${close}` : said, {
                headers: { 'content-type': 'text/event-stream' },
              });
            },
          });
          yield* Effect.promise(() => api.close());
          api = yield* Effect.promise(() =>
            startTestApi(undefined, {
              OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: `http://127.0.0.1:${collector.port}/v1/traces`,
              ANTHROPIC_API_KEY: 'synthetic-key',
              ANTHROPIC_API_URL: `http://127.0.0.1:${provider.port}`,
            }),
          );
        }),
      ),
    );

    afterEach(() =>
      Effect.runPromise(
        Effect.gen(function* () {
          yield* Effect.promise(() => api.close());
          yield* Effect.promise(() => provider.stop(true));
        }),
      ),
    );

    const askTheModel = Effect.fnUntraced(function* () {
      const session = yield* Effect.promise(() => signInAs(api.url, 'synthetic-install'));
      yield* Effect.promise(() =>
        request(api.url)
          .post('/analysis/text')
          .set({ authorization: `Bearer ${session.body.accessToken}` })
          .send({ text: 'SYNTHETICSECRET meal' }),
      );
      const metrics = yield* readMetrics();
      yield* Effect.promise(() => api.close());
      expect(seen.length).toBeGreaterThan(0);
      return metrics;
    });

    const rounds = (metrics: string) => linesOf(metrics, 'gloups_api_model_rounds_total{');

    it('tells the provider nothing about our traces', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          yield* askTheModel();

          for (const headers of seen) {
            expect(headers.has('traceparent')).toBe(false);
            expect(headers.has('b3')).toBe(false);
          }
        }),
      ));

    it('records the call as a dependency, and neither prompt nor answer', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          yield* askTheModel();

          const exported = yield* spans();
          const keys = attributeKeys(exported);
          expect(keys).toContain('dependency.name');
          expect(keys).toContain('dependency.outcome');
          expect(Arr.filter([...keys], (key) => !KEPT_ATTRIBUTES.has(key))).toEqual([]);
          expect(Arr.join(bodies, '\n')).not.toMatch(SECRET);
        }),
      ));

    it('records how the answer ended, on the call it belongs to', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          yield* askTheModel();

          const exported = yield* spans();
          const call = Arr.findFirst(exported, (span) => hasAttribute(span, 'dependency.finish_reason'));
          expect(finishReason(exported)?.value.stringValue).toBe('stop');
          expect(Option.map(call, (span) => hasAttribute(span, 'dependency.name')).pipe(Option.getOrUndefined)).toBe(
            true,
          );
        }),
      ));

    it('counts a round by how it ended, and nothing of what was said', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          const metrics = yield* askTheModel();

          expect(Arr.some(rounds(metrics), Str.includes('reason="stop"'))).toBe(true);
          expect(Arr.join(rounds(metrics), '\n')).not.toMatch(SECRET);
        }),
      ));

    // The counters live as long as the process, so each kind is read as a
    // total: a round adds to its own kind and leaves the other where it was.
    const counted = (metrics: string, usage: 'missing' | 'reported') =>
      Arr.reduce(
        Arr.filter(rounds(metrics), Str.includes(`usage="${usage}"`)),
        0,
        (total, line) => total + Number(Str.split(line, ' ').at(-1)),
      );

    it('tells a round that reported its usage from one that did not', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          const before = yield* readMetrics();
          // The provider gives the usage at the close of an answer: cut short, there is none.
          ended = false;
          const without = yield* askTheModel();
          expect(counted(without, 'missing')).toBeGreaterThan(counted(before, 'missing'));
          expect(counted(without, 'reported')).toBe(counted(before, 'reported'));

          api = yield* Effect.promise(() =>
            startTestApi(undefined, {
              ANTHROPIC_API_KEY: 'synthetic-key',
              ANTHROPIC_API_URL: `http://127.0.0.1:${provider.port}`,
            }),
          );
          ended = true;
          const reported = yield* askTheModel();
          expect(counted(reported, 'reported')).toBeGreaterThan(counted(without, 'reported'));
        }),
      ));

    it('counts a stream that closed without a reason as none', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          ended = false;
          const metrics = yield* askTheModel();

          expect(Arr.some(rounds(metrics), Str.includes('reason="none"'))).toBe(true);
          const exported = yield* spans();
          expect(finishReason(exported)?.value.stringValue).toBe('none');
        }),
      ));

    it('keeps a provider failure to its kind', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          status = 500;
          yield* askTheModel();

          expect(Arr.join(bodies, '\n')).toContain('"dependency.outcome"');
          expect(Arr.join(bodies, '\n')).not.toMatch(SECRET);
          expect(Arr.join(lines, '\n')).not.toMatch(SECRET);
        }),
      ));
  });

  describe('mobile events', () => {
    const event = {
      name: 'screen',
      operation: 'meal',
      outcome: 'success',
      platform: 'ios',
      release: 'synthetic-release',
      timestamp: '2026-11-06T10:00:00.000Z',
      durationMs: 1250,
    };
    const written: Cloudflare.AnalyticsEngine.DataPoint[] = [];
    let failWrite = false;

    beforeEach(() =>
      Effect.runPromise(
        Effect.gen(function* () {
          written.length = 0;
          failWrite = false;
          const dataset = {
            writeDataPoint: (point: Cloudflare.AnalyticsEngine.DataPoint) =>
              failWrite
                ? Effect.fail(MobileEventsNotStored.make())
                : Effect.sync(() => {
                    written.push(point);
                  }),
          } as unknown as Cloudflare.AnalyticsEngine.DatasetClient;
          yield* Effect.promise(() => api.close());
          api = yield* Effect.promise(() =>
            startTestApi(new AgentStub(), {}, undefined, analyticsEngineMobileEventSinkLayer(dataset)),
          );
        }),
      ),
    );

    afterEach(() => api.close());

    const report = (events: unknown[]) => request(api.url).post('/api/telemetry/mobile').send({ events });

    it('writes a validated event to Analytics Engine', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          const { body } = yield* Effect.promise(() => report([event]).expect(202));

          expect(body).toEqual({ accepted: 1 });
          expect(written).toEqual([
            {
              indexes: ['ios'],
              blobs: ['screen', 'meal', 'success', 'ios', 'synthetic-release'],
              doubles: [1, 1250],
            },
          ]);
        }),
      ));

    it('counts events by what the dashboards group on', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          yield* Effect.promise(() => report([event]).expect(202));

          const text = yield* readMetrics();
          expect(text).toContain('gloups_mobile_events_total{');
          expect(text).toContain('operation="meal"');
          expect(text).toContain('gloups_mobile_duration_seconds_bucket{');
        }),
      ));

    it('stores nothing beyond the listed fields', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          yield* Effect.promise(() =>
            report([{ ...event, weightKg: 71.37, note: 'SYNTHETICSECRET', userId: 'SYNTHETICSECRET' }]).expect(202),
          );

          const stored = yield* toJson(written);
          expect(stored).not.toMatch(SECRET);
          expect(stored).not.toContain('weightKg');
        }),
      ));

    it('refuses what is not on a list', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          yield* Effect.promise(() => report([{ ...event, operation: 'SYNTHETICSECRET' }]).expect(400));
          yield* Effect.promise(() => report([{ ...event, release: 'SYNTHETICSECRET note with spaces' }]).expect(400));
          yield* Effect.promise(() => report([{ ...event, durationMs: 400_000 }]).expect(400));
          yield* Effect.promise(() => report(Array.from({ length: 21 }, () => event)).expect(400));

          expect(written).toEqual([]);
          const metrics = yield* readMetrics();
          expect(metrics).not.toMatch(SECRET);
        }),
      ));

    it('keeps a storage failure from the app, and counts the loss', () =>
      Effect.runPromise(
        Effect.gen(function* () {
          failWrite = true;
          yield* Effect.promise(() => report([event]).expect(202));

          const metrics = yield* readMetrics();
          expect(metrics).toContain('gloups_mobile_telemetry_dropped_total{platform="ios"}');
        }),
      ));
  });

  it('answers health checks untraced, and reports the database', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const answer = yield* Effect.promise(() => request(api.url).get('/healthz').expect(200));
        expect(answer.body).toEqual({ status: 'ok' });
        yield* Effect.promise(() => api.close());

        const exported = yield* spans();
        expect(Arr.filter(exported, (span) => hasAttribute(span, 'http.route'))).toEqual([]);
      }),
    ));
});
