import { httpMethod, httpRoute } from "@observability/http-route";
import { SpanKind } from "@opentelemetry/api";
import type { Attributes, SpanContext } from "@opentelemetry/api";
import type { ExportResult } from "@opentelemetry/core";
import { resourceFromAttributes } from "@opentelemetry/resources";
import type { Resource } from "@opentelemetry/resources";
import type { ReadableSpan, SpanExporter } from "@opentelemetry/sdk-trace-base";
import { z } from "zod";

interface PrivateParent {
  parentSpanContext?: SpanContext;
}

const sqlOperation = z
  .string()
  .transform((value) => value.toUpperCase())
  .pipe(
    z.enum([
      "SELECT",
      "INSERT",
      "UPDATE",
      "DELETE",
      "BEGIN",
      "COMMIT",
      "ROLLBACK",
      "CONNECT",
      "OTHER",
    ])
  )
  .catch("OTHER");

const privateContext = (value: SpanContext): SpanContext => {
  const sanitized: SpanContext = {
    spanId: value.spanId,
    traceFlags: value.traceFlags,
    traceId: value.traceId,
  };

  if (value.isRemote !== undefined) {
    sanitized.isRemote = value.isRemote;
  }

  return sanitized;
};

export class PrivateSpanExporter implements SpanExporter {
  private readonly exporter: SpanExporter;
  private readonly resource: Resource;

  constructor(exporter: SpanExporter, environment: string, revision: string) {
    this.exporter = exporter;
    this.resource = resourceFromAttributes({
      "deployment.environment.name": environment,
      "service.name": "gloups-api",
      "service.version": revision,
    });
  }

  export(
    spans: ReadableSpan[],
    onExportResult: (result: ExportResult) => void
  ) {
    this.exporter.export(
      spans.map((span) => this.sanitize(span)),
      onExportResult
    );
  }

  shutdown() {
    return this.exporter.shutdown();
  }

  forceFlush() {
    return this.exporter.forceFlush?.() ?? Promise.resolve();
  }

  private sanitize(span: ReadableSpan): ReadableSpan {
    const attributes: Attributes = {};
    let name = "operation";

    if (
      span.instrumentationScope.name === "@opentelemetry/instrumentation-pg"
    ) {
      // The pinned PG instrumentation records query text, not an operation.
      // Inspect only its first keyword in memory; export the fixed enum below.
      const statement = z
        .string()
        .catch("")
        .parse(
          span.attributes["db.query.text"] ?? span.attributes["db.statement"]
        )
        .slice(0, 64);

      const inferred = ["pg.connect", "pg-pool.connect"].includes(span.name)
        ? "CONNECT"
        : statement.match(/^\s*(?<operation>[a-z]+)/iu)?.groups?.["operation"];

      const raw =
        span.attributes["db.operation.name"] ??
        span.attributes["db.operation"] ??
        inferred;

      const operation = sqlOperation.parse(raw);

      name = `postgresql.${operation.toLowerCase()}`;
      attributes["db.system.name"] = "postgresql";
      attributes["db.operation.name"] = operation;
    } else if (span.kind === SpanKind.SERVER) {
      const method = httpMethod(
        z.string().catch("OTHER").parse(span.attributes["http.request.method"])
      );

      const rawRoute = span.attributes["http.route"];

      const route =
        rawRoute === "/api/auth/reset-password/:token" ||
        rawRoute === "/api/auth/callback/:provider"
          ? rawRoute
          : httpRoute(z.string().catch("").parse(rawRoute));

      name = `${method} ${route}`;
      attributes["http.request.method"] = method;
      attributes["http.route"] = route;

      const status = z
        .number()
        .int()
        .min(100)
        .max(599)
        .safeParse(span.attributes["http.response.status_code"]);

      if (status.success) {
        attributes["http.response.status_code"] = status.data;
      }
    } else if (span.attributes["dependency.name"] === "email") {
      const operation =
        span.attributes["dependency.operation"] === "verification"
          ? "verification"
          : "password-reset";

      name = `email.${operation}`;
      attributes["dependency.name"] = "email";
      attributes["dependency.operation"] = operation;
      attributes["dependency.provider"] =
        span.attributes["dependency.provider"] === "resend" ? "resend" : "http";
      attributes["dependency.outcome"] =
        span.attributes["dependency.outcome"] === "success"
          ? "success"
          : "error";
    }

    const parent: PrivateParent = {};

    if (span.parentSpanContext) {
      parent.parentSpanContext = privateContext(span.parentSpanContext);
    }

    return {
      attributes,
      droppedAttributesCount: span.droppedAttributesCount,
      droppedEventsCount: span.droppedEventsCount,
      droppedLinksCount: span.droppedLinksCount,
      duration: span.duration,
      endTime: span.endTime,
      ended: span.ended,
      events: [],
      instrumentationScope: {
        name:
          span.instrumentationScope.name === "@opentelemetry/instrumentation-pg"
            ? "@opentelemetry/instrumentation-pg"
            : "gloups-api",
      },
      kind: span.kind,
      links: [],
      name,
      ...parent,
      resource: this.resource,
      spanContext: () => privateContext(span.spanContext()),
      startTime: span.startTime,
      status: { code: span.status.code },
    };
  }
}
