import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { performance } from "node:perf_hooks";

import { API_CONFIG } from "@api/api-config.module";
import type { ApiConfig } from "@api/config";
import type { MobileTelemetryEvent } from "@gloups/contracts";
import { Inject, Injectable, Optional } from "@nestjs/common";
import type { OnApplicationShutdown } from "@nestjs/common";
import { ApiLogger } from "@observability/api-logger";
import { ApiMetrics } from "@observability/api-metrics";
import { failureLocation } from "@observability/failure-location";
import { httpMethod, httpRoute } from "@observability/http-route";
import { databaseCode } from "@observability/operational-log";
import type {
  OperationalEvent,
  OperationalLogFields,
} from "@observability/operational-log";
import { OperationalTelemetry } from "@observability/operational-telemetry.port";
import type {
  DependencyObservation,
  FailureObservation,
  InferenceOutcome,
} from "@observability/operational-telemetry.port";
import { PostHogTelemetry } from "@observability/posthog-telemetry";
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
  details: OperationalLogFields;
  failed: boolean;
  settled: boolean;
}

const databaseFailure = z.object({ code: databaseCode });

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
  private readonly logger: ApiLogger;
  private readonly posthog: PostHogTelemetry | undefined;
  private readonly storage = new AsyncLocalStorage<RequestContext>();
  private readonly tracer = trace.getTracer("gloups-api");

  constructor(
    @Inject(API_CONFIG) config: ApiConfig,
    @Inject(ApiMetrics) metrics: ApiMetrics,
    @Inject(ApiLogger) logger: ApiLogger,
    @Optional() @Inject(PostHogTelemetry) posthog?: PostHogTelemetry
  ) {
    super();
    this.config = config;
    this.metrics = metrics;
    this.logger = logger;
    this.posthog = posthog;
    this.logger.bindRequestContext(() => ({
      request_id: this.storage.getStore()?.requestId,
      route: this.storage.getStore()?.route,
    }));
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

    const details = {
      component,
      database_code: parsed.success ? parsed.data.code : undefined,
      error_kind: errorKind,
      ...failureLocation(error),
    };

    const request = this.storage.getStore();

    if (request && !request.settled) {
      request.failed = true;
      Object.assign(request.details, details);
    } else {
      this.log({ ...details, event, level: "error" });
    }

    trace.getActiveSpan()?.setStatus({ code: SpanStatusCode.ERROR });
  }

  observe(
    request: IncomingMessage,
    response: ServerResponse,
    next: () => void
  ) {
    const method = httpMethod(request.method);
    const route = httpRoute(request.url);

    const requestContext: RequestContext = {
      details: {},
      failed: false,
      requestId: randomUUID(),
      route,
      settled: false,
    };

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

    const complete = (aborted: boolean) =>
      context.with(active, () =>
        this.storage.run(requestContext, () => {
          if (requestContext.settled) {
            return;
          }

          requestContext.settled = true;
          const status = response.statusCode;
          span.setAttribute("http.response.status_code", status);

          if (status >= 500 || aborted || requestContext.failed) {
            span.setStatus({ code: SpanStatusCode.ERROR });
          }

          const duration = (performance.now() - started) / 1000;
          const slow = duration * 1000 >= this.config.LOG_SLOW_REQUEST_MS;

          const important =
            status >= 400 || aborted || requestContext.failed || slow;

          const healthyReadiness = route === "/healthz" && !important;

          if (
            !healthyReadiness &&
            (important || Math.random() < this.config.LOG_SUCCESS_SAMPLE_RATE)
          ) {
            let level: "error" | "warn" | "info" = "info";
            let outcome: OperationalEvent["outcome"] = "completed";

            if (status >= 500 || requestContext.failed) {
              level = "error";
            } else if (aborted) {
              level = "warn";
            }

            if (aborted) {
              outcome = "aborted";
            } else if (requestContext.failed) {
              outcome = "error";
            }

            this.log({
              ...requestContext.details,
              duration_seconds: duration,
              event: aborted ? "HTTP_ABORTED" : "HTTP_COMPLETED",
              level,
              method,
              outcome,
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
          const request = this.storage.getStore();

          if (request && !request.settled) {
            // Preserve the failing dependency if later operations succeed.
            if (!request.details.dependency || outcome === "error") {
              Object.assign(request.details, observation);
            }

            request.failed ||= outcome === "error";
          } else {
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
          }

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

  recordInference(outcome: InferenceOutcome) {
    this.metrics.recordInference(outcome);
  }

  reserveInference(units: number) {
    this.metrics.inferenceUnits("reserved", units);
  }

  settleInference(reserved: number, actual: number | null) {
    if (actual === null) {
      this.metrics.inferenceUnits("unconfirmed", reserved);

      return;
    }

    this.metrics.inferenceUnits("settled", actual);
    this.metrics.inferenceUnits("released", reserved - actual);
  }

  private log(event: OperationalEvent) {
    const spanContext = trace.getActiveSpan()?.spanContext();

    const correlationFields: OperationalLogFields & {
      span_id?: string;
      trace_id?: string;
    } = {
      request_id: this.storage.getStore()?.requestId,
    };

    if (spanContext && isSpanContextValid(spanContext)) {
      correlationFields.span_id = spanContext.spanId;
      correlationFields.trace_id = spanContext.traceId;
    }

    this.posthog?.capture(event, correlationFields);
    const { event: name, level, ...fields } = event;
    this.logger[level === "info" ? "log" : level](name, fields);
  }
}
