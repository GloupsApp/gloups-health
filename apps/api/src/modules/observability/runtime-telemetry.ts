import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { performance } from "node:perf_hooks";

import { ApiConfig } from "@api/config";
import type { MobileTelemetryEvent } from "@gloups/contracts";
import { Inject, Injectable } from "@nestjs/common";
import type { OnApplicationShutdown } from "@nestjs/common";
import { ApiMetrics } from "@observability/api-metrics";
import { failureLocation } from "@observability/failure-location";
import { httpMethod, httpRoute } from "@observability/http-route";
import { OperationalTelemetry } from "@observability/operational-telemetry.port";
import type {
  DependencyObservation,
  FailureObservation,
} from "@observability/operational-telemetry.port";
import { shutdownTracing } from "@observability/tracing";
import {
  context,
  isSpanContextValid,
  propagation,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
} from "@opentelemetry/api";
import { z } from "zod";

interface RequestContext {
  requestId: string;
  route: string;
}

interface OperationalEvent {
  event:
    | "API_STARTED"
    | "API_FAILURE"
    | "AUTHENTICATION_FAILURE"
    | "API_STARTUP_FAILED"
    | "HTTP_COMPLETED"
    | "HTTP_ABORTED"
    | "DEPENDENCY_COMPLETED"
    | "AUTH_EMAIL_DELIVERY_FAILED"
    | "MOBILE_EVENT"
    | "TRACE_EXPORT_SHUTDOWN_FAILED";
  level: "info" | "warn" | "error";
  method?: string;
  route?: string;
  status_code?: number;
  duration_seconds?: number | undefined;
  outcome?: string;
  component?: string;
  error_kind?: string;
  database_code?: string | undefined;
  dependency?: string;
  operation?: string;
  provider?: string;
  platform?: string;
  mobile_name?: string;
  mobile_release?: string;
  mobile_timestamp?: string;
  related_request_id?: string | undefined;
  count?: number | undefined;
  source_file?: string;
  source_line?: number;
  source_column?: number;
}

const databaseFailure = z.object({
  code: z.enum([
    "08000",
    "08001",
    "08003",
    "08004",
    "08006",
    "08007",
    "08P01",
    "23502",
    "23503",
    "23505",
    "23514",
    "40001",
    "40P01",
    "53300",
    "53400",
    "57014",
    "57P01",
    "57P02",
    "57P03",
    "ECONNREFUSED",
    "ECONNRESET",
    "ETIMEDOUT",
    "ENOTFOUND",
  ]),
});

const failureKind = (
  error: Error | undefined
): FailureObservation["error_kind"] => {
  if (error?.name === "AbortError" || error?.name === "TimeoutError") {
    return "timeout";
  }

  if (error instanceof TypeError) {
    return "type_error";
  }

  if (error instanceof RangeError) {
    return "range_error";
  }

  return "unexpected";
};

@Injectable()
export class RuntimeTelemetry
  extends OperationalTelemetry
  implements OnApplicationShutdown
{
  private readonly config: ApiConfig;
  private readonly metrics: ApiMetrics;
  private readonly storage = new AsyncLocalStorage<RequestContext>();
  private readonly tracer = trace.getTracer("gloups-api");

  constructor(
    @Inject(ApiConfig) config: ApiConfig,
    @Inject(ApiMetrics) metrics: ApiMetrics
  ) {
    super();
    this.config = config;
    this.metrics = metrics;
  }

  async onApplicationShutdown() {
    try {
      await shutdownTracing();
    } catch {
      this.log({ event: "TRACE_EXPORT_SHUTDOWN_FAILED", level: "error" });
    }
  }

  requestId() {
    return this.storage.getStore()?.requestId ?? randomUUID();
  }

  started() {
    this.log({ event: "API_STARTED", level: "info" });
  }

  failure(component: "api" | "authentication" | "startup", error?: Error) {
    const parsed = databaseFailure.safeParse(error);
    const errorKind = failureKind(error);

    if (this.storage.getStore()?.route !== "/healthz") {
      this.metrics.recordFailure({ component, error_kind: errorKind });
    }

    const events = {
      api: "API_FAILURE",
      authentication: "AUTHENTICATION_FAILURE",
      startup: "API_STARTUP_FAILED",
    } as const;

    const event = events[component];

    this.log({
      component,
      database_code: parsed.success ? parsed.data.code : undefined,
      error_kind: errorKind,
      event,
      level: "error",
      ...failureLocation(error),
    });
    trace.getActiveSpan()?.setStatus({ code: SpanStatusCode.ERROR });
  }

  observe(
    request: IncomingMessage,
    response: ServerResponse,
    next: () => void
  ) {
    const method = httpMethod(request.method);
    const route = httpRoute(request.url);
    const requestContext = { requestId: randomUUID(), route };
    const started = performance.now();

    const parent = propagation.extract(ROOT_CONTEXT, {
      traceparent: request.headers["traceparent"],
    });

    const span = this.tracer.startSpan(
      `${method} ${route}`,
      {
        attributes: { "http.request.method": method, "http.route": route },
        kind: SpanKind.SERVER,
      },
      parent
    );

    const active = trace.setSpan(parent, span);
    response.setHeader("x-request-id", requestContext.requestId);
    let settled = false;

    const complete = (aborted: boolean) =>
      context.with(active, () =>
        this.storage.run(requestContext, () => {
          if (settled) {
            return;
          }

          settled = true;
          const status = response.statusCode;
          span.setAttribute("http.response.status_code", status);

          if (status >= 500 || aborted) {
            span.setStatus({ code: SpanStatusCode.ERROR });
          }

          if (route !== "/healthz" || status >= 500 || aborted) {
            let level: "error" | "warn" | "info" = "info";

            if (status >= 500) {
              level = "error";
            } else if (aborted) {
              level = "warn";
            }

            this.log({
              duration_seconds: (performance.now() - started) / 1000,
              event: aborted ? "HTTP_ABORTED" : "HTTP_COMPLETED",
              level,
              method,
              outcome: aborted ? "aborted" : "completed",
              route,
              status_code: status,
            });
          }

          span.end();
        })
      );

    response.once("finish", () => complete(false));
    response.once("close", () => complete(!response.writableFinished));
    context.with(active, () =>
      this.storage.run(requestContext, () =>
        this.metrics.observe(request, response, next)
      )
    );
  }

  dependency<T>(
    observation: DependencyObservation,
    action: () => Promise<T>
  ): Promise<T> {
    return this.tracer.startActiveSpan(
      `${observation.dependency}.${observation.operation}`,
      {
        attributes: {
          "dependency.name": observation.dependency,
          "dependency.operation": observation.operation,
          "dependency.provider": observation.provider,
        },
        kind: SpanKind.CLIENT,
      },
      async (span) => {
        const started = performance.now();
        let outcome: "success" | "error" = "error";

        try {
          const result = await action();
          outcome = "success";

          return result;
        } catch (error) {
          span.setStatus({ code: SpanStatusCode.ERROR });
          throw error;
        } finally {
          const seconds = (performance.now() - started) / 1000;
          span.setAttribute("dependency.outcome", outcome);
          this.metrics.observeDependency(observation, outcome, seconds);
          this.log({
            ...observation,
            duration_seconds: seconds,
            event:
              outcome === "error"
                ? "AUTH_EMAIL_DELIVERY_FAILED"
                : "DEPENDENCY_COMPLETED",
            level: outcome === "error" ? "error" : "info",
            outcome,
          });
          span.end();
        }
      }
    );
  }

  recordMobile(events: readonly MobileTelemetryEvent[]) {
    this.metrics.recordMobile(events);

    for (const event of events) {
      this.log({
        count: event.count,
        duration_seconds:
          event.durationMs === undefined ? undefined : event.durationMs / 1000,
        event: "MOBILE_EVENT",
        level:
          event.outcome === "error" || event.name === "js_error"
            ? "warn"
            : "info",
        mobile_name: event.name,
        mobile_release: event.release,
        mobile_timestamp: event.timestamp,
        operation: event.operation,
        outcome: event.outcome,
        platform: event.platform,
        related_request_id: event.requestId,
      });
    }
  }

  private log(event: OperationalEvent) {
    const spanContext = trace.getActiveSpan()?.spanContext();

    const tracing =
      spanContext && isSpanContextValid(spanContext)
        ? { span_id: spanContext.spanId, trace_id: spanContext.traceId }
        : {};

    const record = {
      environment: this.config.NODE_ENV,
      observability: true,
      release: this.config.RELEASE_REVISION,
      request_id: this.storage.getStore()?.requestId,
      service: "gloups-api",
      timestamp: new Date().toISOString(),
      ...tracing,
      ...event,
    };

    const stream = event.level === "error" ? process.stderr : process.stdout;
    stream.write(`${JSON.stringify(record)}\n`);
  }
}
