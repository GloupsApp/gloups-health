import type { MobileEvent } from '@gloups/contracts';
import { Context, Data, Effect, Layer, Metric } from 'effect';

const DURATION_BUCKETS = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 300];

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

/** No-op sink for local development and tests that do not inspect stored rows. */
export const noopMobileEventSinkLayer = Layer.succeed(MobileEventSink)({ write: () => Effect.void });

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
