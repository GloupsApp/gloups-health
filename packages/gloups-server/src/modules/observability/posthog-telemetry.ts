import { randomUUID } from "node:crypto";

import { API_CONFIG } from "@api/api-config.module";
import type { ApiConfig } from "@api/config";
import { Inject, Injectable } from "@nestjs/common";
import type { OnApplicationShutdown } from "@nestjs/common";
import {
  operationalEvent,
  operationalLogFields,
} from "@observability/operational-log";
import type {
  OperationalEvent,
  OperationalLogFields,
} from "@observability/operational-log";
import { PrivatePostHog } from "@observability/private-posthog";
import type { EventMessage, PostHog } from "posthog-node";
import { z } from "zod";

const correlation = z.object({
  span_id: z
    .string()
    .regex(/^[a-f\d]{16}$/iu)
    .refine((value) => !/^0+$/u.test(value))
    .optional()
    .catch(undefined),
  trace_id: z
    .string()
    .regex(/^[a-f\d]{32}$/iu)
    .refine((value) => !/^0+$/u.test(value))
    .optional()
    .catch(undefined),
});

const severity = z.enum(["info", "warn", "error"]);

const ignoredRoutes = new Set<string | undefined>([
  "/healthz",
  "/api/telemetry/mobile",
]);

@Injectable()
export class PostHogTelemetry implements OnApplicationShutdown {
  private readonly config: ApiConfig;
  private readonly client?: PostHog;
  private stopping: Promise<void> | undefined;

  constructor(@Inject(API_CONFIG) config: ApiConfig) {
    this.config = config;

    if (config.POSTHOG_PROJECT_TOKEN && config.POSTHOG_HOST) {
      try {
        this.client = new PrivatePostHog(config.POSTHOG_PROJECT_TOKEN, {
          disableGeoip: true,
          enableExceptionAutocapture: false,
          enableLocalEvaluation: false,
          fetchRetryCount: 1,
          fetchRetryDelay: 250,
          flushAt: 20,
          flushInterval: 10_000,
          host: config.POSTHOG_HOST,
          maxBatchSize: 20,
          maxQueueSize: 1000,
          requestTimeout: 5000,
        });
      } catch {
        // Optional telemetry must never prevent application startup.
      }
    }
  }

  capture(
    event: OperationalEvent,
    fields?: OperationalLogFields & { trace_id?: string; span_id?: string }
  ) {
    const { client } = this;

    if (!client || this.stopping) {
      return;
    }

    try {
      const name = operationalEvent.safeParse(event.event);
      const level = severity.safeParse(event.level);

      if (!name.success || !level.success) {
        return;
      }

      const safe = operationalLogFields.parse({ ...event, ...fields });
      const tracing = correlation.parse(fields ?? {});
      const mobile = name.data === "MOBILE_EVENT";

      if (!mobile && ignoredRoutes.has(safe.route)) {
        return;
      }

      const requestId = mobile ? safe.related_request_id : safe.request_id;

      const properties = {
        $process_person_profile: false,
        component: safe.component,
        count: safe.count,
        database_code: safe.database_code,
        dependency: safe.dependency,
        duration_seconds: safe.duration_seconds,
        environment: this.config.NODE_ENV,
        error_kind: safe.error_kind,
        level: level.data,
        method: mobile ? undefined : safe.method,
        mobile_name: safe.mobile_name,
        mobile_release: safe.mobile_release,
        mobile_timestamp: safe.mobile_timestamp,
        observability: true,
        operation: safe.operation,
        outcome: safe.outcome,
        platform: safe.platform,
        provider: safe.provider,
        related_request_id: safe.related_request_id,
        release: mobile ? safe.mobile_release : this.config.RELEASE_REVISION,
        request_id: requestId,
        route: mobile ? undefined : safe.route,
        service: mobile ? "gloups-mobile" : "gloups-api",
        source_column: safe.source_column,
        source_file: safe.source_file,
        source_line: safe.source_line,
        span_id: mobile ? undefined : tracing.span_id,
        status_code: mobile ? undefined : safe.status_code,
        trace_id: mobile ? undefined : tracing.trace_id,
      };

      const message: EventMessage = {
        distinctId: requestId ?? randomUUID(),
        event: name.data,
        properties,
      };

      if (mobile && safe.mobile_timestamp) {
        message.timestamp = new Date(safe.mobile_timestamp);
      }

      client.withContext({}, () => client.capture(message), { fresh: true });
    } catch {
      // Invalid fields or SDK failures must not change application outcomes.
    }
  }

  async onApplicationShutdown() {
    if (!this.client) {
      return;
    }

    this.stopping ??= this.client.shutdown(5000);
    await this.stopping;
  }
}
