import { Array as Arr, Cause, Clock, Effect, Exit, Metric, Option } from 'effect';
import { dual } from 'effect/Function';
import { HttpServerError, HttpServerRequest, type HttpServerResponse } from 'effect/http';
import { failureKind } from './PrivateTelemetry.ts';

/*
 * What the API counts beside Domain's own metrics. Every label is a fixed name:
 * a route's template, never its path.
 */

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
const databaseReady = Metric.gauge('gloups_api_database_ready', {
  description: '1 when the last health check reached the database.',
});

const secondsSince = (startedAt: number) => Effect.map(Clock.currentTimeMillis, (now) => (now - startedAt) / 1000);

/** Notes a failure nobody declared. `component` is a fixed name. */
export const recordFailure: {
  (cause: Cause.Cause<unknown>): (component: string) => Effect.Effect<void>;
  (component: string, cause: Cause.Cause<unknown>): Effect.Effect<void>;
} = dual(
  2,
  Effect.fnUntraced(function* (component: string, cause: Cause.Cause<unknown>) {
    const failure = cause.pipe(Cause.prettyErrors, Arr.head, Option.getOrUndefined);
    const kind = failureKind(failure?.name);
    yield* failures.pipe(Metric.withAttributes({ component, error_kind: kind }), Metric.update(1));
    yield* Effect.logError('Unexpected failure', cause);
  }),
);

/** The route the router matched, or that the handler noted on the request's span. */
const matchedRoute = Effect.currentSpan.pipe(
  Effect.map((span) => span.attributes.get('http.route')),
  Effect.orElseSucceed(() => undefined),
  Effect.map((route) => (typeof route === 'string' ? route : 'other')),
);

/** Counts and times every request the Worker answers. It goes around its whole `fetch`. */
export const observeRequests = <E, R>(handler: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>) =>
  Effect.gen(function* () {
    const { method } = yield* HttpServerRequest.HttpServerRequest;
    const startedAt = yield* Clock.currentTimeMillis;
    return yield* handler.pipe(
      Effect.onExit((exit) =>
        Effect.gen(function* () {
          const status = Exit.isSuccess(exit)
            ? exit.value.status
            : (yield* HttpServerError.causeResponse(exit.cause))[0].status;
          if (Exit.isFailure(exit) && status >= 500 && !Cause.hasInterruptsOnly(exit.cause)) {
            yield* recordFailure('http', exit.cause);
          }
          const labels = { method, route: yield* matchedRoute, status_code: String(status) };
          const seconds = yield* secondsSince(startedAt);
          yield* requests.pipe(Metric.withAttributes(labels), Metric.update(1));
          yield* requestDuration.pipe(Metric.withAttributes(labels), Metric.update(seconds));
        }),
      ),
    );
  });

export const recordDatabaseReady = (ready: boolean) => Metric.update(databaseReady, ready ? 1 : 0);

interface Dependency {
  readonly dependency: string;
  /** A fixed name. It becomes a metric label, so it never holds a value. */
  readonly operation: string;
  readonly provider: string;
}

/** Traces and times a call to a dependency, and notes how it ended. */
export function observeDependency({ dependency, operation, provider }: Dependency) {
  return <A, E, R>(call: Effect.Effect<A, E, R>) =>
    Effect.gen(function* () {
      const startedAt = yield* Clock.currentTimeMillis;
      return yield* call.pipe(
        Effect.onExit((exit) =>
          Effect.gen(function* () {
            const outcome = Exit.isSuccess(exit) ? 'ok' : 'error';
            const labels = { dependency, operation, provider, outcome };
            const seconds = yield* secondsSince(startedAt);
            yield* Effect.annotateCurrentSpan('dependency.outcome', outcome);
            yield* dependencyOperations.pipe(Metric.withAttributes(labels), Metric.update(1));
            yield* dependencyDuration.pipe(Metric.withAttributes(labels), Metric.update(seconds));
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
