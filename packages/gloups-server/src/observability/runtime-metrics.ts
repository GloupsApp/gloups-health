import { monitorEventLoopDelay } from 'node:perf_hooks';
import { Effect, Layer, Metric, Schedule } from 'effect';
import type { TelemetryConfig } from '../config';
import { DatabasePool } from '../db/database';

const SAMPLE_EVERY = '15 seconds';
const NANOSECONDS_PER_SECOND = 1_000_000_000;

const buildInfo = Metric.gauge('gloups_api_build_info', {
  description: 'The running release. The value is always one.',
});
const residentMemory = Metric.gauge('gloups_api_process_resident_memory_bytes', {
  description: 'Memory the API process holds.',
});
const eventLoopLag = Metric.gauge('gloups_api_nodejs_eventloop_lag_p99_seconds', {
  description: 'The slowest one percent of event loop delays since the last sample.',
});
const poolConnections = Metric.gauge('gloups_api_database_pool_connections', {
  description: 'PostgreSQL pool connections by state, including the configured maximum.',
});

/** Samples what only the process can see. Metrics have no use without their port. */
export function runtimeMetricsLayer({ metricsPort, release }: TelemetryConfig) {
  if (metricsPort === 0) return Layer.empty;
  return Layer.effectDiscard(
    Effect.gen(function* () {
      const pool = yield* DatabasePool;
      const lag = monitorEventLoopDelay({ resolution: 20 });
      lag.enable();
      yield* Effect.addFinalizer(() => Effect.sync(() => lag.disable()));
      yield* Metric.update(Metric.withAttributes(buildInfo, { revision: release }), 1);

      const sample = Effect.gen(function* () {
        yield* Metric.update(residentMemory, process.memoryUsage().rss);
        yield* Metric.update(eventLoopLag, (lag.percentile(99) || 0) / NANOSECONDS_PER_SECOND);
        lag.reset();
        const stats = yield* pool.stats;
        for (const [state, connections] of Object.entries(stats)) {
          yield* Metric.update(Metric.withAttributes(poolConnections, { state }), connections);
        }
      });
      yield* sample.pipe(Effect.repeat(Schedule.spaced(SAMPLE_EVERY)), Effect.forkScoped);
    }),
  );
}
