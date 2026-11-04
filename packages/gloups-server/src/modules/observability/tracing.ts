import { register } from "node:module";

import type { ApiConfig } from "@api/config";
import { PrivateSpanExporter } from "@observability/private-span-exporter";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { registerInstrumentations } from "@opentelemetry/instrumentation";
import { PgInstrumentation } from "@opentelemetry/instrumentation-pg";
import { resourceFromAttributes } from "@opentelemetry/resources";
import {
  BatchSpanProcessor,
  ParentBasedSampler,
  TraceIdRatioBasedSampler,
} from "@opentelemetry/sdk-trace-base";
import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";

let shutdown = () => Promise.resolve();

export const shutdownTracing = () => shutdown();

export const startTracing = (config: ApiConfig) => {
  if (!config.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) {
    return;
  }

  register("@opentelemetry/instrumentation/hook.mjs", import.meta.url);

  const exporter = new PrivateSpanExporter(
    new OTLPTraceExporter({
      timeoutMillis: 3000,
      url: config.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT,
    }),
    config.NODE_ENV,
    config.RELEASE_REVISION
  );

  const provider = new NodeTracerProvider({
    resource: resourceFromAttributes({
      "deployment.environment.name": config.NODE_ENV,
      "service.name": "gloups-api",
      "service.version": config.RELEASE_REVISION,
    }),
    sampler: new ParentBasedSampler({
      root: new TraceIdRatioBasedSampler(config.OTEL_TRACES_SAMPLER_ARG),
    }),
    spanLimits: {
      attributeCountLimit: 24,
      attributeValueLengthLimit: 256,
      eventCountLimit: 0,
      linkCountLimit: 0,
    },
    spanProcessors: [
      new BatchSpanProcessor(exporter, {
        exportTimeoutMillis: 3500,
        maxExportBatchSize: 256,
        maxQueueSize: 1024,
        scheduledDelayMillis: 1000,
      }),
    ],
  });

  provider.register({
    contextManager: new AsyncLocalStorageContextManager(),
    propagator: new W3CTraceContextPropagator(),
  });
  registerInstrumentations({
    instrumentations: [
      new PgInstrumentation({ enhancedDatabaseReporting: false }),
    ],
    tracerProvider: provider,
  });
  let stopping: Promise<void> | undefined;
  shutdown = () => {
    stopping ??= provider.shutdown();

    return stopping;
  };
};
