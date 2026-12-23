import * as Alchemy from 'alchemy';
import { Array as Arr, Effect, Layer, Logger, Metric, Option, Redacted, String as Str, Tracer } from 'effect';
import {
  OtlpExporter,
  OtlpLogger,
  OtlpMetrics,
  type OtlpResource,
  OtlpSerialization,
  OtlpTracer,
} from 'effect/observability';
import { Settings } from '../Settings.ts';
import { AxiomIngest, AxiomLogs, AxiomMetrics, AxiomTraces } from './Datasets.ts';

/*
 * Health data must never reach telemetry. Effect records addresses with their
 * query, SQL and client addresses; Domain records the ids of people. So what
 * leaves is filtered where it becomes bytes, by what is listed here: whatever
 * the code or a library records elsewhere stays in the Worker.
 */

/** Everything a span or a log line may say. Add only what can never hold a person's data. */
export const KEPT_ATTRIBUTES: ReadonlySet<string> = new Set([
  'db.operation.name',
  'db.system.name',
  'dependency.finish_reason',
  'dependency.name',
  'dependency.operation',
  'dependency.outcome',
  'dependency.provider',
  'domain.aggregate',
  'domain.command',
  'domain.consumer',
  'domain.kind',
  'domain.outcome',
  'domain.query',
  'domain.read',
  'error.type',
  'gen_ai.usage.input_tokens',
  'gen_ai.usage.output_tokens',
  'gloups.operation',
  'gloups.outcome',
  'http.request.method',
  'http.response.status_code',
  'http.route',
]);

/** Every label of our metrics and Domain's. Each is a closed list of names. */
export const KEPT_LABELS: ReadonlySet<string> = new Set([
  'component',
  'dependency',
  'domain.aggregate',
  'domain.command',
  'domain.consumer',
  'domain.event',
  'domain.kind',
  'domain.operation',
  'domain.outcome',
  'domain.query',
  'domain.system',
  'error_kind',
  'method',
  'name',
  'operation',
  'outcome',
  'platform',
  'provider',
  'reason',
  'route',
  'status_code',
  'usage',
]);

const OUR_METRICS = /^(?:domain\.|gloups_)/;
/** One name or a route's template: no spaces, no quotes, so neither words nor an object. */
const NAME = /^[\w*./:-]{1,128}$/;
const FAILURE_KIND = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

type Attributes = readonly OtlpResource.KeyValue[];

/** What is listed, when its value is a name, a number or a yes or no. */
const listed = (attributes: Attributes, names: ReadonlySet<string>) =>
  Arr.filter(attributes, ({ key, value }) => {
    if (!names.has(key)) return false;
    if (typeof value.stringValue === 'string') return NAME.test(value.stringValue);
    return value.intValue !== undefined || value.doubleValue !== undefined || value.boolValue !== undefined;
  });

/** A failure's name, never its message: messages quote what they failed on. */
export const failureKind = (name: string | undefined) =>
  name !== undefined && FAILURE_KIND.test(name) ? name : 'Error';

/** The kind of failure an exporter noted down beside its message and its stack. */
const failureOf = (attributes: Attributes) =>
  Arr.findFirst(attributes, ({ key }) => key === 'exception.type').pipe(
    Option.map(({ value }) => failureKind(value.stringValue ?? undefined)),
  );

/** What is listed, and the kind of failure unless its own code already named it. */
function described(attributes: Attributes, failure: Option.Option<string>) {
  const kept = listed(attributes, KEPT_ATTRIBUTES);
  if (Option.isNone(failure) || Arr.some(kept, ({ key }) => key === 'error.type')) return kept;
  return Arr.append(kept, { key: 'error.type', value: { stringValue: failure.value } });
}

/** A live read is named by its caller before anyone checks the name. `domain.read` holds it once checked. */
const LIVE_READ = 'Domain.read';
const isLiveRead = (name: string) => Str.startsWith(name, `${LIVE_READ} `);

function privateSpan(span: OtlpTracer.OtlpSpan): OtlpTracer.OtlpSpan {
  const failure = Arr.findFirst(span.events, ({ name }) => name === 'exception').pipe(
    Option.flatMap(({ attributes }) => failureOf(attributes)),
  );
  return {
    ...span,
    name: isLiveRead(span.name) ? LIVE_READ : span.name,
    attributes: described(span.attributes, failure),
    events: [],
    links: [],
    status: { code: span.status.code },
  };
}

/** A line keeps its level, its trace and its kind of failure, never its words. */
function privateLine({ body: _words, ...line }: OtlpLogger.LogRecord): OtlpLogger.LogRecord {
  return { ...line, attributes: described(line.attributes, failureOf(line.attributes)) };
}

const privatePoints = <Point extends { attributes?: OtlpResource.KeyValue[] }>(points: readonly Point[]) =>
  Arr.map(points, (point) => ({ ...point, attributes: listed(point.attributes ?? [], KEPT_LABELS) }));

const privateMetric = ({ name, description, unit, gauge, sum, histogram }: OtlpMetrics.OtlpMetric) => ({
  name,
  ...(description === undefined ? {} : { description }),
  ...(unit === undefined ? {} : { unit }),
  ...(gauge === undefined ? {} : { gauge: { dataPoints: privatePoints(gauge.dataPoints) } }),
  ...(sum === undefined ? {} : { sum: { ...sum, dataPoints: privatePoints(sum.dataPoints) } }),
  ...(histogram === undefined ? {} : { histogram: { ...histogram, dataPoints: privatePoints(histogram.dataPoints) } }),
});

/** Writes only what is listed, whoever recorded the rest. */
export const privately = (
  format: OtlpSerialization.OtlpSerialization['Service'],
): OtlpSerialization.OtlpSerialization['Service'] => ({
  ...format,
  traces: ({ resourceSpans }) =>
    format.traces({
      resourceSpans: Arr.map(resourceSpans, (one) => ({
        resource: one.resource,
        scopeSpans: Arr.map(one.scopeSpans, ({ scope, spans }) => ({ scope, spans: Arr.map(spans, privateSpan) })),
      })),
    }),
  logs: ({ resourceLogs }) =>
    format.logs({
      resourceLogs: Arr.map(resourceLogs, (one) => ({
        ...one,
        scopeLogs: Arr.map(one.scopeLogs, (scope) => ({
          ...scope,
          logRecords: Arr.map(scope.logRecords ?? [], privateLine),
        })),
      })),
    }),
  metrics: ({ resourceMetrics }) =>
    format.metrics({
      resourceMetrics: Arr.map(resourceMetrics, (one) => ({
        ...one,
        scopeMetrics: Arr.map(one.scopeMetrics, (scope) => ({
          ...scope,
          metrics: Arr.map(
            Arr.filter(scope.metrics, ({ name }) => OUR_METRICS.test(name)),
            privateMetric,
          ),
        })),
      })),
    }),
});

/** Domain's own work continues a trace its model stored. A live read's comes from the client that opened it. */
const continuesOurs = (name: string) => Str.startsWith(name, 'Domain.') && !isLiveRead(name);

/**
 * Nobody outside chooses a trace: they could join someone else's or turn it
 * off. A call that brings one belongs to the request it came in, which RPC and
 * MCP leave as a link, and a request starts its own.
 */
export const ownTraces = (tracer: Tracer.Tracer): Tracer.Tracer =>
  Tracer.make({
    span(options) {
      const claimed = Option.exists(options.parent, ({ _tag }) => _tag === 'ExternalSpan');
      if (!claimed || continuesOurs(options.name)) return tracer.span(options);
      const request = Arr.findFirst(options.links, ({ span }) => span._tag === 'Span').pipe(
        Option.map(({ span }) => span),
      );
      return tracer.span({
        ...options,
        parent: request,
        sampled: Option.match(request, { onNone: () => true, onSome: ({ sampled }) => sampled }),
      });
    },
    context: tracer.context,
  });

interface Destination {
  readonly url: string;
  readonly headers?: Record<string, string>;
}

interface Collector {
  readonly traces: Destination;
  readonly logs: Destination;
  readonly metrics: Destination;
}

/** What one event exports, all of it as the event ends: the Worker may stop right after. */
export const exporters = ({ stage, to }: { readonly stage: string; readonly to: Collector }) => {
  const shared = {
    resource: { serviceName: 'gloups-api', attributes: { 'deployment.environment.name': stage } },
    exportInterval: 'Infinity',
    shutdownTimeout: '10 seconds',
  } as const;
  const format = (layer: Layer.Layer<OtlpSerialization.OtlpSerialization>) =>
    OtlpSerialization.OtlpSerialization.pipe(
      Effect.map(privately),
      Layer.effect(OtlpSerialization.OtlpSerialization),
      Layer.provide(layer),
    );

  return Layer.mergeAll(
    OtlpTracer.make({ ...shared, ...to.traces }).pipe(
      Effect.map(ownTraces),
      Layer.effect(Tracer.Tracer),
      Layer.provide(format(OtlpSerialization.layerJson)),
    ),
    // Replaces every logger, so a line cannot reach the console either.
    Logger.layer([OtlpLogger.make({ ...shared, ...to.logs, excludeLogSpans: true })]).pipe(
      Layer.provide(format(OtlpSerialization.layerJson)),
    ),
    // Each event counts for itself: a total kept by one of many isolates, each
    // starting from zero, could not be added to the others'.
    Layer.effectDiscard(OtlpMetrics.make({ ...shared, ...to.metrics, temporality: 'delta' })).pipe(
      Layer.provideMerge(Layer.sync(Metric.MetricRegistry, () => new Map())),
      // The collector may refuse JSON for metrics alone.
      Layer.provide(format(OtlpSerialization.layerProtobuf)),
    ),
  ).pipe(Layer.provide(OtlpExporter.layerFlusher));
};

/** Yielding an output binds it to the Worker, which reads it back at each event. */
const datasetAt = Effect.fnUntraced(function* (
  declared: typeof AxiomTraces,
  endpoint: 'otelLogsEndpoint' | 'otelMetricsEndpoint' | 'otelTracesEndpoint',
) {
  const dataset = yield* declared;
  const url = yield* dataset[endpoint];
  const headers = yield* dataset.otelHeaders;
  return { url, headers };
});

/** Production's collector: what it binds, and how an event reads it. */
const axiom = Effect.gen(function* () {
  const ingest = yield* AxiomIngest;
  const token = yield* ingest.token;
  const traces = yield* datasetAt(AxiomTraces, 'otelTracesEndpoint');
  const logs = yield* datasetAt(AxiomLogs, 'otelLogsEndpoint');
  const metrics = yield* datasetAt(AxiomMetrics, 'otelMetricsEndpoint');
  const read = Effect.fnUntraced(function* (dataset: typeof traces) {
    const secret = yield* token;
    const url = yield* dataset.url;
    const headers = yield* dataset.headers;
    return { url, headers: { ...headers, authorization: `Bearer ${Redacted.value(secret)}` } };
  });
  return Option.some(
    Effect.all({ traces: read(traces), logs: read(logs), metrics: read(metrics) }, { concurrency: 1 }),
  );
});

/** A collector that keeps each signal under its own address, as OpenTelemetry's do. */
const atUrl = ({ href }: URL): Collector => {
  const base = Str.endsWith(href, '/') ? href : `${href}/`;
  return {
    traces: { url: `${base}v1/traces` },
    logs: { url: `${base}v1/logs` },
    metrics: { url: `${base}v1/metrics` },
  };
};

/**
 * The only way out for traces, logs and metrics, of the Worker and of every
 * Durable Object. It leaves Alchemy's own destinations unbound, because its
 * exporters filter nothing. With no collector, as in a local run, nothing is
 * exported and log lines go to the console.
 */
export const PrivateTelemetry = Layer.unwrap(
  Effect.gen(function* () {
    const { prod, telemetryUrl } = yield* Settings;
    const stage = yield* Alchemy.Stage;
    const collector = prod ? yield* axiom : Option.map(telemetryUrl, (base) => Effect.succeed(atUrl(base)));
    return Option.match(collector, {
      onNone: () => Layer.empty,
      onSome: (destinations) =>
        Layer.merge(
          destinations.pipe(
            Effect.map((to) => exporters({ stage, to })),
            Layer.unwrap,
            Alchemy.Telemetry.layer,
          ),
          // An isolate starts before any event and its exporters, and would print. A deploy may.
          globalThis.__ALCHEMY_RUNTIME__ === true ? Logger.layer([]) : Layer.empty,
        ),
    });
  }),
);
