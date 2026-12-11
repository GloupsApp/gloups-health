import { Cause, Clock, Console, Context, DateTime, Effect, Exit, Metric, Option } from 'effect';
import { dual } from 'effect/Function';
import { failureKind } from './private-tracer';
import { toJson } from '../shared/domain/json';

const DURATION_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

const failures = Metric.counter('gloups_api_failures_total', {
  description: 'Unexpected API failures.',
  incremental: true,
});
const requests = Metric.counter('gloups_api_http_requests_total', {
  description: 'Answered API requests.',
  incremental: true,
});
const requestDuration = Metric.histogram('gloups_api_http_request_duration_seconds', {
  description: 'Seconds until a request is answered. A stream counts until its first byte.',
  boundaries: DURATION_BUCKETS,
});
const dependencyOperations = Metric.counter('gloups_api_dependency_operations_total', {
  description: 'Calls to what the API depends on.',
  incremental: true,
});
const dependencyDuration = Metric.histogram('gloups_api_dependency_duration_seconds', {
  description: 'Seconds a call to a dependency took.',
  boundaries: DURATION_BUCKETS,
});
const modelRounds = Metric.counter('gloups_api_model_rounds_total', {
  description: 'Model rounds that reached their end, by how they ended.',
  incremental: true,
});
const databaseReady = Metric.gauge('gloups_api_database_ready', {
  description: '1 when the last health check reached the database.',
});

interface Deployment {
  readonly service: string;
  readonly environment: string;
  readonly release: string;
}

/** Where a log line came from, or nothing when operational logs are off. */
export const OperationalLogs = Context.Reference<Deployment | undefined>('gloups/OperationalLogs', {
  defaultValue: () => undefined,
});

/** The fields the collector keeps. Each is a name or a number, never free text. */
interface OperationalLine {
  readonly event: string;
  readonly level: 'info' | 'error';
  readonly route?: string;
  readonly method?: string;
  readonly status_code?: number;
  readonly duration_seconds?: number;
  readonly component?: string;
  readonly error_kind?: string;
  readonly dependency?: string;
  readonly operation?: string;
  readonly provider?: string;
  readonly outcome?: string;
}

function writeLine(line: OperationalLine) {
  return Effect.gen(function* () {
    const deployment = yield* OperationalLogs;
    if (deployment === undefined) return;
    const span = yield* Effect.option(Effect.currentSpan);
    const trace = Option.match(span, {
      onNone: () => ({}),
      onSome: ({ spanId, traceId }) => ({ span_id: spanId, trace_id: traceId }),
    });
    const now = yield* DateTime.now;
    const timestamp = DateTime.formatIso(now);
    const json = yield* toJson({ observability: true, timestamp, ...deployment, ...trace, ...line });
    yield* Console.log(json);
  });
}

const secondsSince = (startedAt: number) =>
  Effect.map(Clock.currentTimeMillis, (now) => (now - startedAt) / 1000);

/** Counts an answered request by its route, so no path or query reaches a label. */
export const recordRequest: {
  (route: string, status: number, startedAt: number): (method: string) => Effect.Effect<void>;
  (method: string, route: string, status: number, startedAt: number): Effect.Effect<void>;
} = dual(4, (method: string, route: string, status: number, startedAt: number): Effect.Effect<void> =>
  Effect.gen(function* () {
    const seconds = yield* secondsSince(startedAt);
    const attributes = { method, route, status_code: String(status) };
    yield* requests.pipe(Metric.withAttributes(attributes), Metric.update(1));
    yield* requestDuration.pipe(Metric.withAttributes(attributes), Metric.update(seconds));
    yield* writeLine({
      event: 'HTTP_COMPLETED',
      level: 'info',
      method,
      route,
      status_code: status,
      duration_seconds: seconds,
    });
  }),
);

export const recordFailure: {
  (cause: Cause.Cause<unknown>): (component: string) => Effect.Effect<void>;
  (component: string, cause: Cause.Cause<unknown>): Effect.Effect<void>;
} = dual(2, (component: string, cause: Cause.Cause<unknown>): Effect.Effect<void> =>
  Effect.gen(function* () {
    const errorKind = failureKind(cause);
    yield* failures.pipe(Metric.withAttributes({ component, error_kind: errorKind }), Metric.update(1));
    yield* writeLine({ event: 'API_FAILURE', level: 'error', component, error_kind: errorKind });
  }),
);

/**
 * Counts a model round by how it ended. Each label is a closed list. A round that
 * failed is not here: it shows as a dependency error. `none` is a stream that
 * closed without a reason, and a stop with no usage had an end marker and no reason.
 */
export const recordModelRound: {
  (reason: string, usage: 'reported' | 'missing'): (operation: string) => Effect.Effect<void>;
  (operation: string, reason: string, usage: 'reported' | 'missing'): Effect.Effect<void>;
} = dual(3, (operation: string, reason: string, usage: 'reported' | 'missing'): Effect.Effect<void> =>
  modelRounds.pipe(Metric.withAttributes({ operation, reason, usage }), Metric.update(1)),
);

export const recordDatabaseReady = (ready: boolean) => Metric.update(databaseReady, ready ? 1 : 0);

interface Dependency {
  readonly dependency: string;
  /** A fixed name. It becomes a metric label, so it never holds a value. */
  readonly operation: string;
  readonly provider: string;
}

/** Times a call to a dependency and notes how it ended. */
export function observeDependency({ dependency, operation, provider }: Dependency) {
  return <A, E, R>(call: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const startedAt = yield* Clock.currentTimeMillis;
      return yield* call.pipe(
        Effect.onExit((exit) =>
          Effect.gen(function* () {
            const outcome = Exit.isSuccess(exit) ? 'ok' : 'error';
            const seconds = yield* secondsSince(startedAt);
            const attributes = { dependency, operation, provider, outcome };
            yield* Effect.annotateCurrentSpan('dependency.outcome', outcome);
            yield* dependencyOperations.pipe(Metric.withAttributes(attributes), Metric.update(1));
            yield* dependencyDuration.pipe(Metric.withAttributes(attributes), Metric.update(seconds));
            yield* writeLine({
              event: 'DEPENDENCY_COMPLETED',
              level: outcome === 'ok' ? 'info' : 'error',
              duration_seconds: seconds,
              ...attributes,
            });
          }),
        ),
      );
    }).pipe(
      Effect.withSpan(`${dependency}.${operation}`, {
        kind: 'client',
        attributes: {
          'dependency.name': dependency,
          'dependency.operation': operation,
          'dependency.provider': provider,
        },
      }),
    );
}
