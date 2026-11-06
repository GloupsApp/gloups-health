import { Effect, Layer, Tracer } from 'effect';
import { FetchHttpClient, HttpMiddleware } from 'effect/http';
import { OtlpExporter, OtlpSerialization, OtlpTracer, PrometheusMetrics } from 'effect/observability';
import type { TelemetryConfig } from '../config';
import { OperationalLogs } from './operations';
import { privateTracer } from './private-tracer';

const SERVICE = 'gloups-api';

function tracesLayer(config: TelemetryConfig) {
  const exporting = OtlpTracer.make({
    url: config.tracesUrl,
    resource: {
      serviceName: SERVICE,
      serviceVersion: config.release,
      attributes: { 'deployment.environment.name': config.environment },
    },
  });
  return Layer.effect(
    Tracer.Tracer,
    Effect.map(exporting, (tracer) => privateTracer(tracer, config.sampleRatio)),
  ).pipe(
    Layer.provideMerge(OtlpExporter.layerFlusher),
    Layer.provide(OtlpSerialization.layerJson),
    Layer.provide(FetchHttpClient.layer),
  );
}

/** Metrics have their own port, so the public one never serves them. */
function metricsLayer(config: TelemetryConfig) {
  return Layer.effectDiscard(
    Effect.gen(function* () {
      const context = yield* Effect.context<never>();
      yield* Effect.acquireRelease(
        Effect.sync(() =>
          Bun.serve({
            hostname: config.metricsHost,
            port: config.metricsPort,
            fetch: () =>
              new Response(PrometheusMetrics.formatUnsafe(context), {
                headers: { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' },
              }),
          }),
        ),
        (server) => Effect.promise(() => server.stop(true)),
      );
    }),
  );
}

/** Traces and operational logs follow the endpoint; with none set, nothing leaves. */
export function telemetryLayer(config: TelemetryConfig) {
  const exporting =
    config.tracesUrl === ''
      ? Layer.empty
      : Layer.mergeAll(
          tracesLayer(config),
          HttpMiddleware.layerTracerDisabledForUrls(['/healthz']),
          Layer.succeed(OperationalLogs)({
            service: SERVICE,
            environment: config.environment,
            release: config.release,
          }),
        );
  return Layer.merge(exporting, config.metricsPort === 0 ? Layer.empty : metricsLayer(config));
}
