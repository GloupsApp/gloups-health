import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, Layer, Metric, Schema, Scope, String as Str, Tracer } from 'effect';
import { HttpClient, HttpClientResponse } from 'effect/http';
import { linesOf, pointsOf, type Received, spansOf, valueOf } from '../../test/worker/telemetry.otlp.ts';
import { exporters, KEPT_ATTRIBUTES, KEPT_LABELS } from './PrivateTelemetry.ts';

const to = {
  traces: { url: 'http://collector.test/v1/traces' },
  logs: { url: 'http://collector.test/v1/logs' },
  metrics: { url: 'http://collector.test/v1/metrics' },
};

/** Runs an effect as one event of the Worker, and answers what the collector was sent. */
const exported = <A, E>(event: Effect.Effect<A, E>) =>
  Effect.gen(function* () {
    const received: Received[] = [];
    const client = HttpClient.make((request, url) =>
      Effect.sync(() => {
        const body = request.body._tag === 'Uint8Array' ? request.body.body : new Uint8Array();
        received.push({ path: url.pathname, headers: new Headers(request.headers), body });
        return HttpClientResponse.fromWeb(request, new Response('{}'));
      }),
    );
    const scope = yield* Scope.make();
    const telemetry = yield* exporters({ stage: 'test', to }).pipe(
      Layer.provide(Layer.succeed(HttpClient.HttpClient, client)),
      Layer.buildWithScope(scope),
    );
    const exit = yield* event.pipe(Effect.provideContext(telemetry), Effect.exit);
    yield* Scope.close(scope, exit);
    return received;
  });

const check = <E>(name: string, test: Effect.Effect<void, E>) => it(name, () => Effect.runPromise(test));
const spansFrom = <A, E>(event: Effect.Effect<A, E>) => event.pipe(exported, Effect.map(spansOf));
const linesFrom = <A, E>(event: Effect.Effect<A, E>) => event.pipe(exported, Effect.map(linesOf));
const words = (received: readonly Received[]) =>
  Arr.join(
    Arr.map(received, ({ body }) => Str.toLowerCase(new TextDecoder().decode(body))),
    '\n',
  );
const keysOf = (attributes: { readonly key: string }[]) => Arr.map(attributes, ({ key }) => key);

class SyntheticFailure extends Schema.TaggedError<SyntheticFailure, { readonly brand: unique symbol }>()(
  'SyntheticFailure',
  { message: Schema.String },
) {}

describe('a span', () => {
  check(
    'leaves with the listed attributes and no other',
    Effect.gen(function* () {
      const [span] = yield* spansFrom(
        Effect.void.pipe(
          Effect.withSpan('call', {
            attributes: {
              'http.route': '/meals/:id',
              'http.response.status_code': 200,
              'domain.stream': 'Day/synthetic',
              'url.full': 'https://api.gloups.app/foods?q=synthetic',
              'gen_ai.prompt': 'synthetic',
            },
          }),
        ),
      );
      expect(keysOf(span?.attributes ?? [])).toEqual(['http.route', 'http.response.status_code']);
    }),
  );

  check(
    'loses a listed attribute whose value is not one short name',
    Effect.gen(function* () {
      const [span] = yield* spansFrom(
        Effect.void.pipe(
          Effect.withSpan('call', {
            attributes: {
              'http.route': Str.repeat('x', 129),
              'gloups.outcome': { text: 'synthetic' },
              'gloups.operation': ['synthetic'],
              'dependency.name': 'une pomme',
            },
          }),
        ),
      );
      expect(span?.attributes).toEqual([]);
    }),
  );

  check(
    'leaves without its events and links',
    Effect.gen(function* () {
      const elsewhere = Tracer.externalSpan({ traceId: Str.repeat('c', 32), spanId: Str.repeat('d', 16) });
      const [span] = yield* spansFrom(
        Effect.gen(function* () {
          const current = yield* Effect.currentSpan;
          current.event('synthetic', 0n, { 'domain.seq': 1 });
        }).pipe(
          Effect.withSpan('call', { links: [{ span: elsewhere, attributes: { 'domain.stream': 'synthetic' } }] }),
        ),
      );
      expect(span).toMatchObject({ events: [], links: [] });
    }),
  );

  check(
    'says what kind of failure ended it, and nothing it quoted',
    Effect.gen(function* () {
      const received = yield* exported(
        SyntheticFailure.make({ message: 'the meal text' }).pipe(Effect.fail, Effect.withSpan('call')),
      );
      const [span] = spansOf(received);
      expect(span?.status).toEqual({ code: 2 });
      expect(valueOf('error.type')(span?.attributes)).toBe('SyntheticFailure');
      expect(words(received)).not.toContain('meal text');
    }),
  );

  check(
    'calls a failure with a name of its own making an error',
    Effect.gen(function* () {
      const failure = Object.assign(new Error('synthetic'), { name: 'the meal text' });
      const [span] = yield* spansFrom(Effect.die(failure).pipe(Effect.withSpan('call')));
      expect(valueOf('error.type')(span?.attributes)).toBe('Error');
    }),
  );

  check(
    "keeps a live read's name only once Domain has checked it",
    Effect.gen(function* () {
      const [span] = yield* spansFrom(
        Effect.void.pipe(
          Effect.withSpan('Domain.read synthetic text', { attributes: { 'domain.read': 'DaySheet.watch' } }),
        ),
      );
      expect(span?.name).toBe('Domain.read');
      expect(valueOf('domain.read')(span?.attributes)).toBe('DaySheet.watch');
    }),
  );
});

describe('a trace', () => {
  const chosen = Tracer.externalSpan({ traceId: Str.repeat('a', 32), spanId: Str.repeat('b', 16), sampled: false });

  check(
    'starts here, whatever a caller asks for',
    Effect.gen(function* () {
      for (const name of ['http.server POST', 'Domain.read DaySheet.watch']) {
        const [span] = yield* spansFrom(Effect.void.pipe(Effect.withSpan(name, { kind: 'server', parent: chosen })));
        expect(span?.traceId).toHaveLength(32);
        expect(span?.traceId).not.toBe(chosen.traceId);
        expect(span?.parentSpanId).toBeUndefined();
      }
    }),
  );

  check(
    'holds the calls of its request, when they bring another',
    Effect.gen(function* () {
      const received = yield* exported(
        Effect.gen(function* () {
          const request = yield* Effect.currentSpan;
          yield* Effect.void.pipe(
            Effect.withSpan('RpcServer.LogMeal', {
              kind: 'server',
              parent: chosen,
              links: [{ span: request, attributes: {} }],
            }),
          );
        }).pipe(Effect.withSpan('http.server POST', { kind: 'server' })),
      );
      const [call, request] = spansOf(received);
      expect(call?.name).toBe('RpcServer.LogMeal');
      expect(call).toMatchObject({ traceId: request?.traceId, parentSpanId: request?.spanId });
    }),
  );

  check(
    'goes on from one Durable Object to the next',
    Effect.gen(function* () {
      const stored = Tracer.externalSpan({ traceId: Str.repeat('a', 32), spanId: Str.repeat('b', 16), sampled: true });
      const [span] = yield* spansFrom(
        Effect.void.pipe(Effect.withSpan('Domain.decide Day.LogMeal', { kind: 'server', parent: stored })),
      );
      expect(span).toMatchObject({ traceId: stored.traceId, parentSpanId: stored.spanId });
    }),
  );
});

describe('a log line', () => {
  check(
    'leaves with its level, its trace and its kind of failure, never its words',
    Effect.gen(function* () {
      const received = yield* exported(
        Effect.logError('would lose state on Weight/the-person').pipe(
          Effect.annotateLogs({ 'domain.key': 'the-person', 'domain.aggregate': 'Day' }),
          Effect.andThen(Effect.logWarning('failed', SyntheticFailure.make({ message: 'the-person' }))),
          Effect.withSpan('call'),
        ),
      );
      const [first, second] = linesOf(received);
      const [span] = spansOf(received);
      expect(first).toMatchObject({ severityText: 'Error', traceId: span?.traceId });
      expect(first?.body).toBeUndefined();
      expect(keysOf(first?.attributes ?? [])).toEqual(['domain.aggregate']);
      expect(second?.severityText).toBe('Warn');
      expect(words(received)).not.toContain('the-person');
    }),
  );

  check(
    'names the failure it was given',
    Effect.gen(function* () {
      const [line] = yield* linesFrom(
        SyntheticFailure.make({ message: 'synthetic' }).pipe(Effect.fail, Effect.tapCause(Effect.logError)),
      );
      expect(valueOf('error.type')(line?.attributes)).toBe('SyntheticFailure');
    }),
  );
});

describe('a metric', () => {
  const counter = Metric.counter('gloups_synthetic_total', { incremental: true });
  const count = counter.pipe(Metric.withAttributes({ outcome: 'ok', person: 'the-person' }), Metric.update(1));

  check(
    'leaves with the listed labels, if it is ours',
    Effect.gen(function* () {
      const received = yield* exported(
        count.pipe(Effect.andThen(Metric.update(Metric.counter('someone_elses_total', { incremental: true }), 1))),
      );
      expect(pointsOf(received)).toEqual([
        { name: 'gloups_synthetic_total', delta: true, labels: { outcome: 'ok' }, value: 1 },
      ]);
      expect(words(received)).not.toContain('the-person');
    }),
  );

  check(
    'counts what one event did, not all since the isolate started',
    Effect.gen(function* () {
      yield* exported(count.pipe(Effect.andThen(count)));
      const received = yield* exported(count);
      expect(Arr.map(pointsOf(received), ({ value }) => value)).toEqual([1]);
    }),
  );
});

check(
  'describes the service and nothing about the machine',
  Effect.gen(function* () {
    const received = yield* exported(Effect.void.pipe(Effect.withSpan('call')));
    expect(words(received)).toContain('"gloups-api"');
    expect(words(received)).toContain('"deployment.environment.name"');
  }),
);

it('lists no name that could hold a person, a key or a flow', () => {
  const unwanted = /stream|\.key|\.id|correlation|command_id|query\.text|url|user|address/;
  expect(Arr.filter([...KEPT_ATTRIBUTES, ...KEPT_LABELS], (name) => unwanted.test(name))).toEqual([]);
});
