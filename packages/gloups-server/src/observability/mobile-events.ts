import type { MobileEvent } from '@gloups/contracts';
import { Context, Data, Effect, Layer, Metric, Redacted } from 'effect';
import { HttpClient, HttpClientRequest } from 'effect/http';
import type { TelemetryConfig } from '../config';
import { observeDependency } from './operations';

const DURATION_BUCKETS = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 300];
const INSERT = 'INSERT INTO telemetry.mobile_events FORMAT JSONEachRow';

const events = Metric.counter('gloups_mobile_events_total', {
  description: 'Validated client-reported mobile events; delivery is best effort.',
  incremental: true,
});
const durations = Metric.histogram('gloups_mobile_duration_seconds', {
  description: 'Client-reported mobile operation duration in seconds.',
  boundaries: DURATION_BUCKETS,
});
const dropped = Metric.counter('gloups_mobile_telemetry_dropped_total', {
  description: 'Mobile telemetry events lost before they were stored.',
  incremental: true,
});

export class MobileEventsNotStored extends Data.TaggedError('MobileEventsNotStored') {}

/** Where events are kept for analysis. Metrics count them either way. */
export class MobileEventSink extends Context.Service<
  MobileEventSink,
  { write(rows: readonly MobileEvent[]): Effect.Effect<void, MobileEventsNotStored> }
>()('gloups/observability/MobileEventSink') {}

function row(event: MobileEvent) {
  return JSON.stringify({
    timestamp: event.timestamp.toISOString().slice(0, 19).replace('T', ' '),
    name: event.name,
    operation: event.operation,
    outcome: event.outcome,
    platform: event.platform,
    release: event.release,
    duration_ms: event.durationMs ?? null,
    count: event.count ?? 1,
  });
}

/** ClickHouse batches the inserts itself, so a phone's handful of events is cheap. */
export function mobileEventSinkLayer({ clickhouse }: TelemetryConfig) {
  if (clickhouse.url === '') return Layer.succeed(MobileEventSink)({ write: () => Effect.void });
  const url = new URL(clickhouse.url);
  url.searchParams.set('query', INSERT);
  url.searchParams.set('async_insert', '1');
  url.searchParams.set('wait_for_async_insert', '0');
  const insert = HttpClientRequest.post(url, {
    headers: {
      'x-clickhouse-user': clickhouse.user,
      'x-clickhouse-key': Redacted.value(clickhouse.password),
    },
  });
  return Layer.effect(
    MobileEventSink,
    Effect.map(HttpClient.HttpClient, (http) => {
      const client = HttpClient.filterStatusOk(http);
      return MobileEventSink.of({
        write: (rows) =>
          client.execute(HttpClientRequest.bodyText(insert, rows.map(row).join('\n'))).pipe(
            Effect.mapError(() => new MobileEventsNotStored()),
            Effect.timeoutOrElse({
              duration: '2 seconds',
              orElse: () => Effect.fail(new MobileEventsNotStored()),
            }),
            Effect.asVoid,
            observeDependency({ dependency: 'clickhouse', operation: 'insert', provider: 'self-hosted' }),
          ),
      });
    }),
  );
}

function count({ name, operation, outcome, platform, durationMs, count: times = 1 }: MobileEvent) {
  return Effect.gen(function* () {
    if (name === 'queue_dropped') {
      yield* Metric.update(Metric.withAttributes(dropped, { platform }), times);
    }
    yield* Metric.update(Metric.withAttributes(events, { platform, name, operation, outcome }), times);
    if (durationMs === undefined) return;
    yield* Metric.update(Metric.withAttributes(durations, { platform, name, operation }), durationMs / 1000);
  });
}

/** A phone's report is best effort: losing it is counted, and never reaches the app. */
export const recordMobileEvents = (batch: readonly MobileEvent[]) =>
  Effect.gen(function* () {
    if (batch.length === 0) return;
    yield* Effect.forEach(batch, count, { discard: true });
    const sink = yield* MobileEventSink;
    yield* sink.write(batch).pipe(
      Effect.catch(() =>
        Effect.forEach(
          batch,
          ({ platform, count: times = 1 }) => Metric.update(Metric.withAttributes(dropped, { platform }), times),
          { discard: true },
        ),
      ),
    );
  });
