import * as Cloudflare from '@alchemy.run/cloudflare';
import type { MobileEvent } from '@gloups/contracts';
import { RuntimeContext } from 'alchemy';
import { Context, Effect, Layer, Metric } from 'effect';
import { MobileEventsDataset } from './Datasets.ts';

const DURATION_BUCKETS = [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 300];

const counted = Metric.counter('gloups_mobile_events_total', {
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

const lost = ({ platform, count: times = 1 }: MobileEvent) =>
  dropped.pipe(Metric.withAttributes({ platform }), Metric.update(times));

const count = Effect.fnUntraced(function* (event: MobileEvent) {
  const { name, operation, outcome, platform, durationMs, count: times = 1 } = event;
  if (name === 'queue_dropped') yield* lost(event);
  yield* counted.pipe(Metric.withAttributes({ platform, name, operation, outcome }), Metric.update(times));
  if (durationMs === undefined) return;
  yield* durations.pipe(Metric.withAttributes({ platform, name, operation }), Metric.update(durationMs / 1000));
});

/** The anonymous events a phone reports: counted, and one row each in Analytics Engine. */
export class MobileEvents extends Context.Service<
  MobileEvents,
  {
    /** Best effort: a row that cannot be written is counted as lost, and the app never hears of it. */
    readonly record: (events: readonly MobileEvent[]) => Effect.Effect<void>;
  }
>()('@gloups/server/Telemetry/MobileEvents') {
  static readonly layer = Layer.effect(
    MobileEvents,
    Effect.gen(function* () {
      const runtime = yield* RuntimeContext;
      const dataset = yield* MobileEventsDataset;
      const rows = yield* Cloudflare.AnalyticsEngine.WriteDataset(dataset);
      // The columns are named one by one, so a field added to the contract is not stored unseen.
      const write = (event: MobileEvent) =>
        rows
          .writeDataPoint({
            indexes: [event.platform],
            blobs: [event.name, event.operation, event.outcome, event.platform, event.release],
            doubles: [event.count ?? 1, event.durationMs ?? 0],
          })
          .pipe(Effect.catch(() => lost(event)));
      return MobileEvents.of({
        record: (events) =>
          Effect.forEach(events, (event) => Effect.andThen(count(event), write(event)), {
            concurrency: 1,
            discard: true,
          }).pipe(Effect.provideService(RuntimeContext, runtime)),
      });
    }),
  ).pipe(Layer.provide(RuntimeContext.phantom));
}
