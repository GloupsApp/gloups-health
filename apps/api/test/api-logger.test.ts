import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { mock, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

import { readConfig } from "@api/config";
import { ConsoleLogger } from "@nestjs/common";
import { ApiLogger } from "@observability/api-logger";
import { ApiMetrics } from "@observability/api-metrics";
import { RuntimeTelemetry } from "@observability/runtime-telemetry";
import { z } from "zod";

const configuration = (overrides: NodeJS.ProcessEnv = {}) =>
  readConfig({
    API_URL: "http://127.0.0.1:4345",
    AUTH_SECRET: "synthetic-authentication-secret-for-testing",
    DATABASE_URL: "postgresql://synthetic:synthetic@localhost/synthetic",
    EMAIL_DELIVERY_TOKEN: "synthetic-delivery-token-for-testing",
    EMAIL_DELIVERY_URL: "http://127.0.0.1/messages",
    NODE_ENV: "test",
    ...overrides,
  });

const signal = () => {
  const events = new EventTarget();

  return {
    promise: once(events, "ready"),
    resolve: () => events.dispatchEvent(new Event("ready")),
  };
};

const captureOutput = () => {
  const output: string[] = [];

  const originals = {
    stderr: process.stderr.write.bind(process.stderr),
    stdout: process.stdout.write.bind(process.stdout),
  };

  const writers = (["stdout", "stderr"] as const).map((name) =>
    mock.method(process[name], "write", (chunk: string | Uint8Array) => {
      const text = String(chunk);
      output.push(text);

      if (text.startsWith("{")) {
        return true;
      }

      return originals[name](chunk);
    })
  );

  return {
    output,
    records: () =>
      output
        .filter((chunk) => chunk.startsWith("{"))
        .flatMap((chunk) =>
          chunk
            .trim()
            .split("\n")
            .map((line) =>
              z.record(z.string(), z.unknown()).parse(JSON.parse(line))
            )
        ),
    restore: () => {
      for (const writer of writers) {
        writer.mock.restore();
      }
    },
  };
};

test("Nest logger preserves the collector schema and excludes arbitrary data and exception text", () => {
  const config = configuration();
  const logger = new ApiLogger(config);
  assert.ok(logger instanceof ConsoleLogger);
  const captured = captureOutput();

  try {
    logger.log("HTTP_COMPLETED", {
      duration_seconds: 0.125,
      headers: { authorization: "synthetic-private-bearer" },
      method: "GET",
      password: "synthetic-private-password",
      request_id: "d4ac52bb-e2be-42f2-a122-1643a710ccaa",
      route: "/api/me",
      status_code: 200,
    });
    logger.error(
      new Error("synthetic-private-health-and-password"),
      "Error: synthetic-private-stack\n at privateFunction (/private/secret:3:4)",
      "synthetic-private-context"
    );

    const records = captured.records();

    const completed = records.find(
      (record) => record["event"] === "HTTP_COMPLETED"
    );

    assert.ok(completed);
    assert.equal(completed["observability"], true);
    assert.equal(completed["level"], "info");
    assert.equal(completed["service"], "gloups-api");
    assert.equal(completed["environment"], "test");
    assert.equal(completed["release"], "unknown");
    z.iso.datetime().parse(completed["timestamp"]);
    assert.equal(completed["method"], "GET");
    assert.equal(completed["duration_seconds"], 0.125);
    assert.equal(completed["status_code"], 200);
    assert.equal(
      completed["request_id"],
      "d4ac52bb-e2be-42f2-a122-1643a710ccaa"
    );
    assert.equal(completed["params"], undefined);
    assert.ok(records.some((record) => record["event"] === "NEST_LOG"));

    for (const record of records) {
      z.record(
        z.string(),
        z.union([z.string(), z.number(), z.boolean()])
      ).parse(record);
    }

    assert.doesNotMatch(
      captured.output.join(""),
      /synthetic-private|privateFunction|authorization|password|headers/u
    );
  } finally {
    captured.restore();
  }
});

test("Nest level controls keep debug off by default and support runtime changes", () => {
  const logger = new ApiLogger(configuration());
  const captured = captureOutput();

  try {
    logger.debug("HTTP_COMPLETED", { route: "/api/me" });
    logger.verbose("HTTP_COMPLETED", { route: "/api/me" });
    assert.equal(captured.records().length, 0);

    logger.setLogLevels(["debug", "log", "warn", "error", "fatal"]);
    logger.debug("HTTP_COMPLETED", { route: "/api/me" });
    assert.equal(captured.records().length, 1);
    assert.equal(captured.records()[0]?.["level"], "debug");

    logger.setLogLevels(["error", "fatal"]);
    logger.log("HTTP_COMPLETED", { route: "/api/me" });
    logger.warn("HTTP_COMPLETED", { route: "/api/me" });
    assert.equal(captured.records().length, 1);
    logger.error("API_FAILURE", { component: "api", error_kind: "unexpected" });
    assert.equal(captured.records().length, 2);
  } finally {
    captured.restore();
  }
});

const requestFixture = async (
  overrides: NodeJS.ProcessEnv,
  handle: (
    telemetry: RuntimeTelemetry,
    request: IncomingMessage,
    response: ServerResponse
  ) => void | Promise<void>
) => {
  const config = configuration(overrides);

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

  const server = createServer((request, response) =>
    telemetry.observe(request, response, () => {
      Promise.resolve(handle(telemetry, request, response)).catch(assert.fail);
    })
  );

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = z.object({ port: z.number() }).parse(server.address());

  return {
    close: async () => {
      await promisify(server.close.bind(server))();
      await metrics.onModuleDestroy();
    },
    origin: `http://127.0.0.1:${port}`,
  };
};

test("concurrent requests retain isolated accumulated context and emit once after finish and close", async () => {
  const firstStarted = signal();
  const releaseFirst = signal();
  const captured = captureOutput();

  const fixture = await requestFixture(
    {},
    async (telemetry, request, response) => {
      if (request.url?.startsWith("/api/me")) {
        await telemetry.dependency(
          { dependency: "email", operation: "verification", provider: "http" },
          async () => {
            firstStarted.resolve();
            await releaseFirst.promise;
          }
        );
      } else {
        telemetry.failure("api", new TypeError("synthetic-private-error"));
        response.statusCode = 503;
      }

      response.end();
    }
  );

  try {
    const first = fetch(
      `${fixture.origin}/api/me?token=synthetic-private-token`
    );

    await firstStarted.promise;
    const second = await fetch(`${fixture.origin}/api/auth/ok`);
    await second.text();
    releaseFirst.resolve();
    const firstResponse = await first;
    await firstResponse.text();

    const records = captured.records();
    assert.equal(records.length, 2);

    const firstRecord = records.find(
      (record) =>
        record["request_id"] === firstResponse.headers.get("x-request-id")
    );

    const secondRecord = records.find(
      (record) => record["request_id"] === second.headers.get("x-request-id")
    );

    assert.ok(firstRecord);
    assert.ok(secondRecord);
    assert.equal(firstRecord["event"], "HTTP_COMPLETED");
    assert.equal(secondRecord["event"], "HTTP_COMPLETED");
    assert.equal(firstRecord["route"], "/api/me");
    assert.equal(firstRecord["dependency"], "email");
    assert.equal(firstRecord["operation"], "verification");
    assert.equal(firstRecord["error_kind"], undefined);
    assert.equal(secondRecord["dependency"], undefined);
    assert.equal(secondRecord["error_kind"], "type_error");
    assert.equal(secondRecord["status_code"], 503);
    assert.doesNotMatch(captured.output.join(""), /synthetic-private|\?token/u);
  } finally {
    releaseFirst.resolve();
    await fixture.close();
    captured.restore();
  }
});

test("zero successful-request sampling retains client errors and handled failures while dropping health and fast successes", async () => {
  const captured = captureOutput();

  const fixture = await requestFixture(
    { LOG_SLOW_REQUEST_MS: "300000", LOG_SUCCESS_SAMPLE_RATE: "0" },
    async (telemetry, request, response) => {
      if (request.url === "/api/auth/ok") {
        response.statusCode = 400;
      } else if (request.url === "/api/auth/sign-in/email") {
        telemetry.failure(
          "authentication",
          new Error("synthetic-private-auth")
        );
      } else if (request.url === "/api/auth/request-password-reset") {
        await assert.rejects(
          telemetry.dependency(
            {
              dependency: "email",
              operation: "password-reset",
              provider: "http",
            },
            () => Promise.reject(new Error("synthetic-private-delivery"))
          )
        );
      }

      response.end();
    }
  );

  try {
    await Promise.all(
      [
        "/api/me",
        "/healthz",
        "/api/auth/ok",
        "/api/auth/sign-in/email",
        "/api/auth/request-password-reset",
      ].map(async (path) => {
        const response = await fetch(`${fixture.origin}${path}`);
        await response.text();
      })
    );

    const records = captured.records();
    assert.deepEqual(
      records.map((record) => record["route"]).toSorted(),
      [
        "/api/auth/ok",
        "/api/auth/sign-in/email",
        "/api/auth/request-password-reset",
      ].toSorted()
    );
    assert.ok(records.every((record) => record["event"] === "HTTP_COMPLETED"));
    assert.doesNotMatch(captured.output.join(""), /synthetic-private/u);
  } finally {
    await fixture.close();
    captured.restore();
  }
});

test("slow completed requests bypass successful-request sampling", async () => {
  const captured = captureOutput();

  const fixture = await requestFixture(
    { LOG_SLOW_REQUEST_MS: "1", LOG_SUCCESS_SAMPLE_RATE: "0" },
    async (_telemetry, _request, response) => {
      await delay(5);
      response.end();
    }
  );

  try {
    const response = await fetch(`${fixture.origin}/api/me`);
    await response.text();
    const records = captured.records();
    assert.equal(records.length, 1);
    assert.equal(records[0]?.["event"], "HTTP_COMPLETED");
    assert.ok(Number(records[0]?.["duration_seconds"]) >= 0.001);
  } finally {
    await fixture.close();
    captured.restore();
  }
});

test("a disconnected response emits one abort event even when successful sampling is disabled", async () => {
  const requestStarted = signal();
  const responseClosed = signal();
  const captured = captureOutput();

  const fixture = await requestFixture(
    { LOG_SUCCESS_SAMPLE_RATE: "0" },
    (_telemetry, _request, response) => {
      response.flushHeaders();
      response.once("close", () => responseClosed.resolve());
      requestStarted.resolve();
    }
  );

  try {
    const request = httpRequest(`${fixture.origin}/api/me`);
    request.on("error", () => {});
    const received = once(request, "response");
    request.end();
    await requestStarted.promise;
    const [response] = await received;
    response.on("error", () => {});
    response.destroy();
    await responseClosed.promise;
    const records = captured.records();
    assert.equal(records.length, 1);
    assert.equal(records[0]?.["event"], "HTTP_ABORTED");
    assert.equal(records[0]?.["outcome"], "aborted");
  } finally {
    await fixture.close();
    captured.restore();
  }
});
