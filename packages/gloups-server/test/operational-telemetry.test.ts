import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import type { SpawnSyncReturns } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { readConfig } from "@api/config";
import { ApiLogger } from "@observability/api-logger";
import { ApiMetrics } from "@observability/api-metrics";
import { failureLocation } from "@observability/failure-location";
import { RuntimeTelemetry } from "@observability/runtime-telemetry";
import { z } from "zod";

const instrumentationUrl = new URL(
  "../src/instrumentation.js",
  import.meta.url
);

const assertSafeStartupExit = (result: SpawnSyncReturns<string>) => {
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.doesNotMatch(
    result.stderr,
    /synthetic|Error:|Invalid configuration|\bat /u
  );

  const lines = result.stderr.trim().split("\n");
  assert.equal(lines.length, 1);

  z.strictObject({
    component: z.literal("startup"),
    environment: z.literal("unknown"),
    error_kind: z.literal("initialization"),
    event: z.literal("API_STARTUP_FAILED"),
    level: z.literal("error"),
    observability: z.literal(true),
    release: z.literal("unknown"),
    service: z.literal("gloups-api"),
    timestamp: z.iso.datetime(),
  }).parse(JSON.parse(lines[0] ?? ""));
};

test("invalid preload configuration emits one safe failure and never runs the application", () => {
  const result = spawnSync(
    process.execPath,
    [
      "--import",
      instrumentationUrl.href,
      "--eval",
      'process.stdout.write("synthetic-application-ran")',
    ],
    {
      encoding: "utf-8",
      env: { AUTH_SECRET: "synthetic-private-configuration-value" },
      timeout: 5000,
    }
  );

  assertSafeStartupExit(result);
});

test("tracing initializes before PostgreSQL loads and flushes a safe failure before terminating the preload", () => {
  const tracingUrl = new URL(
    "../src/modules/observability/tracing.js",
    import.meta.url
  );

  const preload = `
    import { registerHooks } from "node:module";
    globalThis.syntheticPostgresLoadedBeforeTracing = false;
    registerHooks({
      load(url, context, nextLoad) {
        if (url.includes("/node_modules/pg/")) {
          globalThis.syntheticPostgresLoadedBeforeTracing = true;
        }
        if (url === ${JSON.stringify(tracingUrl.href)}) {
          return {
            format: "module",
            shortCircuit: true,
            source: 'export const startTracing = () => { if (globalThis.syntheticPostgresLoadedBeforeTracing) { process.stdout.write("synthetic-postgres-before-tracing"); } throw new Error("synthetic-private-tracing-failure"); };',
          };
        }
        return nextLoad(url, context);
      },
    });
    const write = process.stderr.write.bind(process.stderr);
    process.stderr.write = (record, callback) => {
      setTimeout(() => write(record, callback), 50);
      return true;
    };
    await import(${JSON.stringify(instrumentationUrl.href)});
  `;

  const result = spawnSync(
    process.execPath,
    [
      "--import",
      `data:text/javascript,${encodeURIComponent(preload)}`,
      "--eval",
      'process.stdout.write("synthetic-application-ran")',
    ],
    {
      encoding: "utf-8",
      env: {
        API_URL: "https://api.example.test",
        AUTH_SECRET: "synthetic-authentication-secret-for-testing",
        DATABASE_URL: "postgresql://synthetic:synthetic@localhost/synthetic",
        EMAIL_DELIVERY_TOKEN: "synthetic-delivery-token-for-testing",
        EMAIL_DELIVERY_URL: "https://delivery.example.test/messages",
        NODE_ENV: "production",
      },
      timeout: 5000,
    }
  );

  assertSafeStartupExit(result);
});

test("a provider factory failure emits only the safe startup failure", () => {
  const mainUrl = new URL("../src/main.js", import.meta.url);
  const appModuleUrl = new URL("../src/app.module.js", import.meta.url);

  const failingModuleUrl = new URL(
    "startup/failing-provider.js",
    import.meta.url
  );

  const preload = `
    import { registerHooks } from "node:module";
    registerHooks({
      resolve(specifier, context, nextResolve) {
        const resolved = nextResolve(specifier, context);
        return resolved.url === ${JSON.stringify(appModuleUrl.href)}
          ? nextResolve(${JSON.stringify(failingModuleUrl.href)}, context)
          : resolved;
      },
    });
  `;

  const result = spawnSync(
    process.execPath,
    [
      "--import",
      `data:text/javascript,${encodeURIComponent(preload)}`,
      fileURLToPath(mainUrl),
    ],
    {
      encoding: "utf-8",
      env: {
        API_URL: "https://api.example.test",
        AUTH_SECRET: "synthetic-authentication-secret-for-testing",
        DATABASE_URL: "postgresql://synthetic:synthetic@localhost/synthetic",
        EMAIL_DELIVERY_TOKEN: "synthetic-delivery-token-for-testing",
        EMAIL_DELIVERY_URL: "https://delivery.example.test/messages",
        LOG_LEVEL: "debug",
        NODE_ENV: "test",
      },
      stdio: ["ignore", "pipe", "pipe", "pipe"],
      timeout: 5000,
    }
  );

  assert.equal(result.output[3], "provider invoked");
  assertSafeStartupExit(result);
});

const source = {
  source_column: 7,
  source_file:
    "packages/gloups-server/dist/modules/iam/accounts/commands/resolve-account.service.js",
  source_line: 42,
};

const syntheticFailure = () => {
  const message =
    "synthetic-private-password-and-health\n    at fake (/private/secret-home/packages/gloups-server/src/fake.ts:999:8)";

  const error = new TypeError(message);
  error.stack = `${error.name}: ${message}\n    at secretFunction (https://private.example.test/reset/secret-token:1:2)\n    at privateFunction (file:///private/secret-home/${source.source_file}:${source.source_line}:${source.source_column})\n    at laterFunction (/app/packages/gloups-server/src/main.ts:1:1)`;

  return error;
};

test("unexpected failures retain only the first owned location after the complete message", () => {
  const error = syntheticFailure();
  assert.deepEqual(failureLocation(error), source);
  assert.doesNotMatch(
    JSON.stringify(failureLocation(error)),
    /secret|private|password|health|Function|fake/u
  );
  assert.match(error.message, /synthetic-private/u);
});

test("locations reject external URLs, traversal, invalid coordinates and custom stack getters", () => {
  for (const location of [
    "https://private.example.test/packages/gloups-server/src/main.ts:42:7",
    "/private/packages/gloups-server/src/../secret.ts:42:7",
    "/private/packages/gloups-server/dist/main.js:0:7",
    "/private/packages/gloups-server/dist/main.js:42:1000001",
    `/private/packages/gloups-server/src/${"a".repeat(250)}.ts:42:7`,
  ]) {
    const error = new Error("synthetic-secret");
    error.stack = `Error: synthetic-secret\n    at sensitiveFunction (${location})`;
    assert.equal(failureLocation(error), undefined);
  }

  const accessor = new Error("synthetic-secret");
  Object.defineProperty(accessor, "stack", {
    get: () => {
      throw new Error("synthetic-secret-accessor");
    },
  });
  assert.equal(failureLocation(accessor), undefined);
});

const port = (server: Server) =>
  z.object({ port: z.number() }).parse(server.address()).port;

const unusedPort = async () => {
  const listener = createServer();
  listener.listen(0, "127.0.0.1");
  await once(listener, "listening");
  const value = port(listener);
  await promisify(listener.close.bind(listener))();

  return value;
};

test("safe failure events correlate with initialized low-volume counters and exclude readiness failures", async () => {
  const metricsPort = await unusedPort();

  const config = readConfig({
    API_URL: "http://127.0.0.1:4345",
    AUTH_SECRET: "synthetic-authentication-secret-for-testing",
    DATABASE_URL: "postgresql://synthetic:synthetic@localhost/synthetic",
    EMAIL_DELIVERY_TOKEN: "synthetic-delivery-token-for-testing",
    EMAIL_DELIVERY_URL: "http://127.0.0.1/messages",
    METRICS_PORT: String(metricsPort),
    NODE_ENV: "test",
  });

  const metrics = new ApiMetrics(
    config,
    () => Promise.resolve(),
    () => ({ idle: 0, maximum: 10, total: 0, waiting: 0 })
  );

  const telemetry = new RuntimeTelemetry(
    config,
    metrics,
    new ApiLogger(config)
  );

  const output: string[] = [];

  const stderr = mock.method(
    process.stderr,
    "write",
    (chunk: string | Uint8Array) => {
      output.push(String(chunk));

      return true;
    }
  );

  const server = createServer((request, response) =>
    telemetry.observe(request, response, () => {
      telemetry.failure("api", syntheticFailure());
      response.statusCode = 503;
      response.end();
    })
  );

  try {
    await metrics.onApplicationBootstrap();
    server.listen(0, "127.0.0.1");
    await once(server, "listening");

    const scrape = async () => {
      const response = await fetch(`http://127.0.0.1:${metricsPort}/metrics`);

      return response.text();
    };

    const before = await scrape();

    const counter =
      'gloups_api_failures_total{component="api",error_kind="type_error"}';

    assert.equal(before.includes(`${counter} 0`), true);
    assert.equal(
      before
        .split("\n")
        .filter((line) => line.startsWith("gloups_api_failures_total{")).length,
      12
    );

    const failed = await fetch(
      `http://127.0.0.1:${port(server)}/api/me?token=synthetic-secret-token`
    );

    assert.equal(failed.status, 503);
    const afterFailure = await scrape();
    assert.equal(afterFailure.includes(`${counter} 1`), true);
    const readiness = await fetch(`http://127.0.0.1:${port(server)}/healthz`);
    assert.equal(readiness.status, 503);
    const afterReadiness = await scrape();
    assert.equal(afterReadiness.includes(`${counter} 1`), true);

    const records = output
      .join("")
      .trim()
      .split("\n")
      .map((line: string) => JSON.parse(line));

    const record = records.find(
      (value) =>
        value.event === "HTTP_COMPLETED" &&
        value.request_id === failed.headers.get("x-request-id")
    );

    assert.ok(record);
    assert.equal(
      records.filter((value) => value.request_id === record.request_id).length,
      1,
      "A failed request must emit one accumulated completion record"
    );
    assert.equal(record.error_kind, "type_error");
    assert.equal(record.source_file, source.source_file);
    assert.equal(record.source_line, source.source_line);
    assert.equal(record.source_column, source.source_column);
    assert.doesNotMatch(
      output.join(""),
      /secret|private|password|health-and|Function|fake/u
    );
  } finally {
    stderr.mock.restore();
    await promisify(server.close.bind(server))();
    await metrics.onModuleDestroy();
  }
});

test("mobile HTTP timings cannot change the account journey timing population", async () => {
  const metricsPort = await unusedPort();

  const config = readConfig({
    API_URL: "http://127.0.0.1:4345",
    AUTH_SECRET: "synthetic-authentication-secret-for-testing",
    DATABASE_URL: "postgresql://synthetic:synthetic@localhost/synthetic",
    EMAIL_DELIVERY_TOKEN: "synthetic-delivery-token-for-testing",
    EMAIL_DELIVERY_URL: "http://127.0.0.1/messages",
    METRICS_PORT: String(metricsPort),
    NODE_ENV: "test",
  });

  const metrics = new ApiMetrics(
    config,
    () => Promise.resolve(),
    () => ({ idle: 0, maximum: 10, total: 0, waiting: 0 })
  );

  const common = {
    operation: "account_refresh",
    outcome: "success",
    platform: "ios",
    release: "synthetic.1",
    timestamp: "2026-11-01T12:00:00Z",
  } as const;

  try {
    await metrics.onApplicationBootstrap();
    metrics.recordMobile([
      { ...common, durationMs: 250, name: "http", outcome: "http_2xx" },
      { ...common, durationMs: 250, name: "http", outcome: "http_2xx" },
      { ...common, durationMs: 1000, name: "journey" },
    ]);

    const response = await fetch(`http://127.0.0.1:${metricsPort}/metrics`);
    const output = await response.text();

    const sample = (kind: "count" | "sum", name: "http" | "journey") => {
      const line = output
        .split("\n")
        .find(
          (entry) =>
            entry.startsWith(`gloups_mobile_duration_seconds_${kind}{`) &&
            [
              `name="${name}"`,
              'platform="ios"',
              'operation="account_refresh"',
            ].every((label) => entry.includes(label))
        );

      assert.ok(line);

      return Number(line.split(" ").at(-1));
    };

    assert.equal(sample("count", "http"), 2);
    assert.equal(sample("sum", "http"), 0.5);
    assert.equal(sample("count", "journey"), 1);
    assert.equal(sample("sum", "journey"), 1);
  } finally {
    await metrics.onModuleDestroy();
  }
});
