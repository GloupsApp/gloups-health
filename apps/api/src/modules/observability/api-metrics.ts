import { once } from "node:events";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { performance } from "node:perf_hooks";
import { promisify } from "node:util";

import { API_CONFIG } from "@api/api-config.module";
import type { ApiConfig } from "@api/config";
import {
  DATABASE_POOL_STATS,
  DATABASE_READY,
} from "@database/database-readiness.port";
import type { DatabasePoolStats } from "@database/database-readiness.port";
import type { MobileTelemetryEvent } from "@gloups/contracts";
import { Inject, Injectable } from "@nestjs/common";
import type { OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { httpMethod, httpRoute } from "@observability/http-route";
import type {
  DependencyObservation,
  FailureObservation,
  InferenceOutcome,
} from "@observability/operational-telemetry.port";
import {
  collectDefaultMetrics,
  Counter,
  Gauge,
  Histogram,
  Registry,
} from "prom-client";

@Injectable()
export class ApiMetrics implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly config: ApiConfig;
  private readonly registry = new Registry();
  private readonly failures = new Counter({
    help: "Unexpected API failures outside readiness probes.",
    labelNames: ["component", "error_kind"] as const,
    name: "gloups_api_failures_total",
    registers: [this.registry],
  });
  private readonly requests = new Counter({
    help: "Completed API HTTP requests.",
    labelNames: ["method", "route", "status_code"] as const,
    name: "gloups_api_http_requests_total",
    registers: [this.registry],
  });
  private readonly duration = new Histogram({
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    help: "API HTTP request duration in seconds, including authentication middleware.",
    labelNames: ["method", "route", "status_code"] as const,
    name: "gloups_api_http_request_duration_seconds",
    registers: [this.registry],
  });
  private readonly inFlight = new Gauge({
    help: "API HTTP requests currently being handled.",
    labelNames: ["method", "route"] as const,
    name: "gloups_api_http_requests_in_flight",
    registers: [this.registry],
  });
  private readonly aborted = new Counter({
    help: "API HTTP responses closed before completion.",
    labelNames: ["method", "route"] as const,
    name: "gloups_api_http_requests_aborted_total",
    registers: [this.registry],
  });
  private readonly dependencies = new Counter({
    help: "Dependency operations by outcome; email success means provider acceptance.",
    labelNames: ["dependency", "operation", "provider", "outcome"] as const,
    name: "gloups_api_dependency_operations_total",
    registers: [this.registry],
  });
  private readonly dependencyDuration = new Histogram({
    buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
    help: "Dependency operation duration in seconds.",
    labelNames: ["dependency", "operation", "provider", "outcome"] as const,
    name: "gloups_api_dependency_duration_seconds",
    registers: [this.registry],
  });
  private readonly mobileEvents = new Counter({
    help: "Validated client-reported mobile events; delivery is best effort.",
    labelNames: ["platform", "name", "operation", "outcome"] as const,
    name: "gloups_mobile_events_total",
    registers: [this.registry],
  });
  private readonly inferenceOutcomes = new Counter({
    help: "Synthetic companion inference outcomes without account or context labels.",
    labelNames: ["outcome"] as const,
    name: "gloups_api_synthetic_inference_outcomes_total",
    registers: [this.registry],
  });
  private readonly inferenceBudgetUnits = new Counter({
    help: "Synthetic budget accounting units without account or context labels.",
    labelNames: ["stage"] as const,
    name: "gloups_api_synthetic_inference_budget_units_total",
    registers: [this.registry],
  });
  private readonly mobileDuration = new Histogram({
    buckets: [0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60, 300],
    help: "Client-reported mobile operation duration in seconds.",
    labelNames: ["platform", "name", "operation"] as const,
    name: "gloups_mobile_duration_seconds",
    registers: [this.registry],
  });
  private readonly mobileDropped = new Counter({
    help: "Client-reported mobile telemetry events dropped before delivery.",
    labelNames: ["platform"] as const,
    name: "gloups_mobile_telemetry_dropped_total",
    registers: [this.registry],
  });
  private readonly databaseChecks = new Counter({
    help: "Live database readiness checks performed by metric collection.",
    labelNames: ["outcome"] as const,
    name: "gloups_api_database_readiness_checks_total",
    registers: [this.registry],
  });
  private readonly databaseDuration = new Histogram({
    buckets: [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.5, 1, 2, 5, 10],
    help: "Live database readiness check duration in seconds.",
    labelNames: ["outcome"] as const,
    name: "gloups_api_database_readiness_duration_seconds",
    registers: [this.registry],
  });
  private readonly databaseReady: Gauge;
  private readonly server = createServer((request, response) => {
    this.scrape(request, response).catch(() => {
      response.statusCode = 503;
      response.end();
    });
  });

  constructor(
    @Inject(API_CONFIG) config: ApiConfig,
    @Inject(DATABASE_READY) ready: () => Promise<void>,
    @Inject(DATABASE_POOL_STATS) poolStats: () => DatabasePoolStats
  ) {
    this.config = config;

    for (const component of ["api", "authentication", "startup"] as const) {
      for (const kind of [
        "timeout",
        "type_error",
        "range_error",
        "unexpected",
      ] as const) {
        this.failures.labels(component, kind).inc(0);
      }
    }

    for (const operation of ["verification", "password-reset"] as const) {
      for (const outcome of ["success", "error"] as const) {
        const labels = {
          dependency: "email",
          operation,
          outcome,
          provider: config.EMAIL_DELIVERY_PROVIDER,
        };

        this.dependencies
          .labels("email", operation, config.EMAIL_DELIVERY_PROVIDER, outcome)
          .inc(0);
        this.dependencyDuration.zero(labels);
      }
    }

    this.databaseReady = new Gauge({
      collect: async () => {
        const started = performance.now();
        let outcome: "success" | "error" = "error";

        try {
          await ready();
          this.databaseReady.set(1);
          outcome = "success";
        } catch {
          this.databaseReady.set(0);
        } finally {
          this.databaseChecks.inc({ outcome });
          this.databaseDuration.observe(
            { outcome },
            (performance.now() - started) / 1000
          );
        }
      },
      help: "Whether the API database readiness query succeeds (1 ready, 0 unavailable).",
      name: "gloups_api_database_ready",
      registers: [this.registry],
    });

    const pool = new Gauge({
      collect: () => {
        const stats = poolStats();

        for (const [state, value] of Object.entries(stats)) {
          pool.set({ state }, value);
        }
      },
      help: "API PostgreSQL pool connections by state, including configured maximum.",
      labelNames: ["state"] as const,
      name: "gloups_api_database_pool_connections",
      registers: [this.registry],
    });

    new Gauge({
      help: "API build metadata. The value is always one.",
      labelNames: ["revision", "environment"] as const,
      name: "gloups_api_build_info",
      registers: [this.registry],
    }).set(
      { environment: config.NODE_ENV, revision: config.RELEASE_REVISION },
      1
    );
    collectDefaultMetrics({ prefix: "gloups_api_", register: this.registry });
    this.server.requestTimeout = 5000;
    this.server.headersTimeout = 5000;
    this.server.maxConnections = 10;
  }

  async onApplicationBootstrap() {
    this.server.listen(this.config.METRICS_PORT, "127.0.0.1");
    await once(this.server, "listening");
  }

  async onModuleDestroy() {
    if (this.server.listening) {
      await promisify(this.server.close.bind(this.server))();
    }
  }

  observe(
    request: IncomingMessage,
    response: ServerResponse,
    next: () => void
  ) {
    const started = performance.now();

    const labels = {
      method: httpMethod(request.method),
      route: httpRoute(request.url),
    };

    let settled = false;
    this.inFlight.inc(labels);

    const complete = (aborted: boolean) => {
      if (settled) {
        return;
      }

      settled = true;
      this.inFlight.dec(labels);

      if (aborted) {
        this.aborted.inc(labels);
      } else {
        const completed = { ...labels, status_code: response.statusCode };
        this.requests.inc(completed);
        this.duration.observe(completed, (performance.now() - started) / 1000);
      }
    };

    response.once("finish", () => complete(false));
    response.once("close", () => complete(!response.writableFinished));
    next();
  }

  recordFailure(observation: FailureObservation) {
    this.failures.inc(observation);
  }

  recordInference(outcome: InferenceOutcome) {
    this.inferenceOutcomes.inc({ outcome });
  }

  inferenceUnits(
    stage: "reserved" | "settled" | "released" | "unconfirmed",
    units: number
  ) {
    this.inferenceBudgetUnits.inc({ stage }, units);
  }

  observeDependency(
    observation: DependencyObservation,
    outcome: "success" | "error",
    seconds: number
  ) {
    const labels = { ...observation, outcome };
    this.dependencies.inc(labels);
    this.dependencyDuration.observe(labels, seconds);
  }

  recordMobile(events: readonly MobileTelemetryEvent[]) {
    for (const event of events) {
      const { name, operation, outcome, platform } = event;
      this.mobileEvents.inc({ name, operation, outcome, platform });

      if (event.durationMs !== undefined) {
        this.mobileDuration.observe(
          { name, operation, platform },
          event.durationMs / 1000
        );
      }

      if (name === "queue_dropped") {
        this.mobileDropped.inc({ platform }, event.count ?? 1);
      }
    }
  }

  private async scrape(request: IncomingMessage, response: ServerResponse) {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");

    if (request.method !== "GET" || request.url !== "/metrics") {
      response.statusCode = 404;
      response.end();

      return;
    }

    response.setHeader("Content-Type", this.registry.contentType);
    response.end(await this.registry.metrics());
  }
}
