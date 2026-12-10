import { Effect, Layer, Tracer } from 'effect';
import { FetchHttpClient, HttpMiddleware } from 'effect/http';
import { OtlpExporter, OtlpSerialization, OtlpTracer } from 'effect/observability';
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

/** Traces and operational logs follow the endpoint; with none set, nothing leaves. */
export function telemetryLayer(config: TelemetryConfig) {
  if (config.tracesUrl === '') return Layer.empty;
  return Layer.mergeAll(
    tracesLayer(config),
    HttpMiddleware.layerTracerDisabledForUrls(['/healthz']),
    Layer.succeed(OperationalLogs)({
      service: SERVICE,
      environment: config.environment,
      release: config.release,
    }),
  );
}
