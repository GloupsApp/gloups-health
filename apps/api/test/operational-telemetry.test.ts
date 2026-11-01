import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { Server } from "node:http";
import { mock, test } from "node:test";
import { promisify } from "node:util";

import { readConfig } from "@api/config";
import { ApiMetrics } from "@observability/api-metrics";
import { failureLocation } from "@observability/failure-location";
import { RuntimeTelemetry } from "@observability/runtime-telemetry";
import { z } from "zod";

const source = {
  source_column: 7,
  source_file:
    "apps/api/dist/modules/iam/accounts/commands/resolve-account.service.js",
  source_line: 42,
};

const syntheticFailure = () => {
  const message =
    "synthetic-private-password-and-health\n    at fake (/private/secret-home/apps/api/src/fake.ts:999:8)";

  const error = new TypeError(message);
  error.stack = `${error.name}: ${message}\n    at secretFunction (https://private.example.test/reset/secret-token:1:2)\n    at privateFunction (file:///private/secret-home/${source.source_file}:${source.source_line}:${source.source_column})\n    at laterFunction (/app/apps/api/src/main.ts:1:1)`;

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
    "https://private.example.test/apps/api/src/main.ts:42:7",
    "/private/apps/api/src/../secret.ts:42:7",
    "/private/apps/api/dist/main.js:0:7",
    "/private/apps/api/dist/main.js:42:1000001",
    `/private/apps/api/src/${"a".repeat(250)}.ts:42:7`,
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

  const telemetry = new RuntimeTelemetry(config, metrics);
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
        value.event === "API_FAILURE" &&
        value.request_id === failed.headers.get("x-request-id")
    );

    assert.ok(record);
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
