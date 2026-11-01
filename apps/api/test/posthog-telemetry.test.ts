import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { mock, test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";

import { readConfig } from "@api/config";
import { ApiLogger } from "@observability/api-logger";
import { ApiMetrics } from "@observability/api-metrics";
import type { OperationalEvent } from "@observability/operational-log";
import { PostHogTelemetry } from "@observability/posthog-telemetry";
import { PrivatePostHog } from "@observability/private-posthog";
import { RuntimeTelemetry } from "@observability/runtime-telemetry";
import { PostHog } from "posthog-node";
import { z } from "zod";

const requestId = "cbb98085-42bd-4fa4-b281-a5c2b73b7582";
const uploadId = "2b4617ae-2288-4a04-8bad-a646a0490ac9";
const traceId = "abcdef0123456789abcdef0123456789";
const spanId = "abcdef0123456789";
const revision = "1234567890abcdef1234567890abcdef12345678";

const configuration = (overrides: NodeJS.ProcessEnv = {}) =>
  readConfig({
    API_URL: "http://127.0.0.1:4345",
    AUTH_SECRET: "synthetic-authentication-secret-for-testing",
    DATABASE_URL: "postgresql://synthetic:synthetic@localhost/synthetic",
    EMAIL_DELIVERY_TOKEN: "synthetic-delivery-token-for-testing",
    EMAIL_DELIVERY_URL: "http://127.0.0.1/messages",
    NODE_ENV: "test",
    RELEASE_REVISION: revision,
    ...overrides,
  });

const capturedEvent = z.object({
  distinct_id: z.string(),
  event: z.string(),
  properties: z.record(z.string(), z.unknown()),
  timestamp: z.iso.datetime(),
});

type CapturedEvent = z.infer<typeof capturedEvent>;

const collector = async (status = 200) => {
  const events: CapturedEvent[] = [];
  const errors: unknown[] = [];
  const received = new EventTarget();

  const server = createServer(async (request, response) => {
    try {
      const chunks: Buffer[] = [];

      for await (const chunk of request) {
        chunks.push(Buffer.from(chunk));
      }

      const data = Buffer.concat(chunks);

      const json = JSON.parse(
        (request.headers["content-encoding"] === "gzip"
          ? gunzipSync(data)
          : data
        ).toString("utf-8")
      );

      events.push(
        ...z.object({ batch: z.array(capturedEvent) }).parse(json).batch
      );
    } catch (error) {
      errors.push(error);
    }

    response.writeHead(status, { "content-type": "application/json" });
    response.end(
      status === 200 ? "{}" : '{"error":"synthetic-private-collector-response"}'
    );
    received.dispatchEvent(new Event("batch"));
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = z.object({ port: z.number() }).parse(server.address());

  return {
    close: promisify(server.close.bind(server)),
    errors,
    events,
    host: `http://127.0.0.1:${port}`,
    received: once(received, "batch"),
  };
};

test("PostHog serializes only allowlisted anonymous fields and clears inherited SDK context", async () => {
  const receiver = await collector();

  const telemetry = new PostHogTelemetry(
    configuration({
      POSTHOG_HOST: receiver.host,
      POSTHOG_PROJECT_TOKEN: "synthetic-project-token",
    })
  );

  const { client } = z
    .object({ client: z.instanceof(PostHog) })
    .parse(telemetry);

  try {
    client.withContext(
      {
        distinctId: "synthetic-private-account-id",
        properties: {
          $set: { email: "private@example.test" },
          credential: "synthetic-private-credential",
          health_content: "synthetic-private-health-content",
        },
        sessionId: "synthetic-private-session-id",
      },
      () => {
        const event = {
          body: "synthetic-private-body",
          duration_seconds: 0.25,
          email: "private@example.test",
          event: "HTTP_COMPLETED",
          level: "info",
          method: "GET",
          outcome: "completed",
          request_id: requestId,
          route: "/api/me?token=synthetic-private-query",
          status_code: 200,
          user_id: "synthetic-private-account-id",
        } satisfies OperationalEvent & {
          body: string;
          email: string;
          user_id: string;
        };

        telemetry.capture(event, { span_id: spanId, trace_id: traceId });
      }
    );

    await telemetry.onApplicationShutdown();
    assert.deepEqual(receiver.errors, []);
    assert.equal(receiver.events.length, 1);
    const [event] = receiver.events;
    assert.ok(event);
    assert.equal(event.event, "HTTP_COMPLETED");
    assert.equal(event.distinct_id, requestId);

    assert.deepEqual(event.properties, {
      $geoip_disable: true,
      $is_server: true,
      $lib: "posthog-node",
      $lib_version: "5.61.1",
      $process_person_profile: false,
      duration_seconds: 0.25,
      environment: "test",
      level: "info",
      method: "GET",
      observability: true,
      outcome: "completed",
      release: revision,
      request_id: requestId,
      route: "/api/me",
      service: "gloups-api",
      span_id: spanId,
      status_code: 200,
      trace_id: traceId,
    });

    assert.doesNotMatch(
      JSON.stringify(receiver.events),
      /private|email|credential|health_content|\$session_id|\$set/u
    );
  } finally {
    await telemetry.onApplicationShutdown();
    await receiver.close();
  }
});

test("mobile reports retain their timestamp and original request without upload context", async () => {
  const receiver = await collector();

  const telemetry = new PostHogTelemetry(
    configuration({
      POSTHOG_HOST: receiver.host,
      POSTHOG_PROJECT_TOKEN: "synthetic-project-token",
    })
  );

  try {
    telemetry.capture(
      {
        count: 4,
        duration_seconds: 0.5,
        event: "MOBILE_EVENT",
        level: "warn",
        mobile_name: "http",
        mobile_release: "mobile.synthetic.1",
        mobile_timestamp: "2026-11-01T12:34:56.000Z",
        operation: "account_refresh",
        outcome: "http_5xx",
        platform: "ios",
        related_request_id: requestId,
      },
      {
        method: "POST",
        request_id: uploadId,
        route: "/api/telemetry/mobile",
        span_id: spanId,
        status_code: 202,
        trace_id: traceId,
      }
    );

    await telemetry.onApplicationShutdown();
    assert.deepEqual(receiver.errors, []);
    assert.equal(receiver.events.length, 1);
    const [event] = receiver.events;
    assert.ok(event);
    assert.equal(event.distinct_id, requestId);
    assert.equal(event.timestamp, "2026-11-01T12:34:56.000Z");
    assert.equal(event.properties["service"], "gloups-mobile");
    assert.equal(event.properties["release"], "mobile.synthetic.1");
    assert.equal(event.properties["request_id"], requestId);
    assert.equal(event.properties["related_request_id"], requestId);
    assert.equal(event.properties["count"], 4);
    assert.equal(event.properties["$process_person_profile"], false);

    for (const key of [
      "route",
      "method",
      "status_code",
      "trace_id",
      "span_id",
    ]) {
      assert.equal(event.properties[key], undefined);
    }

    assert.ok(!JSON.stringify(event).includes(uploadId));
  } finally {
    await telemetry.onApplicationShutdown();
    await receiver.close();
  }
});

test("shutdown drains queued events while readiness, ingestion and invalid fields are excluded", async () => {
  const receiver = await collector();

  const telemetry = new PostHogTelemetry(
    configuration({
      POSTHOG_HOST: receiver.host,
      POSTHOG_PROJECT_TOKEN: "synthetic-project-token",
    })
  );

  try {
    for (const route of ["/healthz", "/api/telemetry/mobile"]) {
      telemetry.capture({
        event: "HTTP_COMPLETED",
        level: "info",
        route,
      });
    }

    for (let index = 0; index < 3; index += 1) {
      telemetry.capture({ event: "API_STARTED", level: "info" });
    }

    const malformed = {
      event: "API_FAILURE",
      level: "error",
      operation: "synthetic-private-operation",
      route: "/synthetic-private-route",
      status_code: -1,
    };

    // SAFETY: This synthetic fixture deliberately violates field types to test the runtime privacy boundary.
    telemetry.capture(malformed as OperationalEvent, {
      span_id: "synthetic-private-span",
      trace_id: "synthetic-private-trace",
    });
    assert.doesNotThrow(() =>
      telemetry.capture({
        event: "API_FAILURE",
        get level(): never {
          throw new Error("synthetic-private-field-access-failure");
        },
      })
    );

    assert.equal(receiver.events.length, 0);
    await telemetry.onApplicationShutdown();
    assert.deepEqual(receiver.errors, []);
    assert.equal(receiver.events.length, 4);
    assert.equal(
      new Set(receiver.events.map((event) => event.distinct_id)).size,
      4
    );
    assert.equal(receiver.events[3]?.properties["route"], "unmatched");
    assert.doesNotMatch(JSON.stringify(receiver.events), /synthetic-private/u);

    for (const event of receiver.events) {
      assert.equal(event.properties["$process_person_profile"], false);
      assert.equal(event.properties["trace_id"], undefined);
      assert.equal(event.properties["span_id"], undefined);
    }
  } finally {
    await telemetry.onApplicationShutdown();
    await receiver.close();
  }
});

test("runtime exports requests independently of log severity and removes mobile upload context", async () => {
  const receiver = await collector();

  const config = configuration({
    LOG_LEVEL: "error",
    POSTHOG_HOST: receiver.host,
    POSTHOG_PROJECT_TOKEN: "synthetic-project-token",
  });

  const posthog = new PostHogTelemetry(config);

  const metrics = new ApiMetrics(
    config,
    () => Promise.resolve(),
    () => ({ idle: 0, maximum: 10, total: 0, waiting: 0 })
  );

  const telemetry = new RuntimeTelemetry(
    config,
    metrics,
    new ApiLogger(config),
    posthog
  );

  let originalRequestId: string | undefined;
  const output: string[] = [];
  const originalStdout = process.stdout.write.bind(process.stdout);

  const stdout = mock.method(
    process.stdout,
    "write",
    (chunk: string | Uint8Array) => {
      const text = z.string().safeParse(chunk);

      if (text.success && text.data.startsWith("{")) {
        output.push(text.data);

        return true;
      }

      return originalStdout(chunk);
    }
  );

  const server = createServer((request, response) =>
    telemetry.observe(request, response, () => {
      if (request.url === "/api/telemetry/mobile") {
        telemetry.recordMobile([
          {
            name: "http",
            operation: "account_refresh",
            outcome: "http_2xx",
            platform: "android",
            release: "mobile.synthetic.1",
            requestId: originalRequestId,
            timestamp: "2026-11-01T12:34:56.000Z",
          },
        ]);
      }

      response.end();
    })
  );

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = z.object({ port: z.number() }).parse(server.address());

  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/me`);
    await response.text();
    originalRequestId = response.headers.get("x-request-id") ?? undefined;
    assert.ok(originalRequestId);

    const uploaded = await fetch(
      `http://127.0.0.1:${port}/api/telemetry/mobile`,
      { method: "POST" }
    );

    await uploaded.text();
    await posthog.onApplicationShutdown();
    assert.deepEqual(output, []);
    assert.deepEqual(receiver.errors, []);
    assert.equal(receiver.events.length, 2);

    const serverEvent = receiver.events.find(
      (event) => event.event === "HTTP_COMPLETED"
    );

    const mobileEvent = receiver.events.find(
      (event) => event.event === "MOBILE_EVENT"
    );

    assert.ok(serverEvent);
    assert.ok(mobileEvent);
    assert.equal(serverEvent.properties["request_id"], originalRequestId);
    assert.equal(serverEvent.properties["route"], "/api/me");
    assert.equal(mobileEvent.properties["request_id"], originalRequestId);
    assert.equal(mobileEvent.properties["service"], "gloups-mobile");
    assert.equal(mobileEvent.properties["route"], undefined);
    assert.equal(mobileEvent.properties["trace_id"], undefined);
    assert.equal(mobileEvent.properties["span_id"], undefined);
    assert.ok(
      !JSON.stringify(mobileEvent).includes(
        uploaded.headers.get("x-request-id") ?? "missing-upload-id"
      )
    );
  } finally {
    stdout.mock.restore();
    await promisify(server.close.bind(server))();
    await metrics.onModuleDestroy();
    await posthog.onApplicationShutdown();
    await receiver.close();
  }
});

test(
  "an unconfigured adapter is inert and automatic collector failures never print private errors",
  { timeout: 10_000 },
  async () => {
    const disabled = new PostHogTelemetry(configuration());
    disabled.capture({ event: "API_STARTED", level: "info" });
    await disabled.onApplicationShutdown();

    const receiver = await collector(400);
    const output: unknown[][] = [];

    const errors = mock.method(console, "error", (...args: unknown[]) => {
      output.push(args);
    });

    const warnings = mock.method(console, "warn", (...args: unknown[]) => {
      output.push(args);
    });

    const telemetry = new PostHogTelemetry(
      configuration({
        POSTHOG_HOST: receiver.host,
        POSTHOG_PROJECT_TOKEN: "synthetic-project-token",
      })
    );

    try {
      for (let index = 0; index < 20; index += 1) {
        assert.doesNotThrow(() =>
          telemetry.capture({ event: "API_STARTED", level: "info" })
        );
      }

      await receiver.received;
      await assert.doesNotReject(telemetry.onApplicationShutdown());
      assert.deepEqual(receiver.errors, []);
      assert.equal(receiver.events.length, 20);
      assert.deepEqual(output, []);
    } finally {
      await telemetry.onApplicationShutdown();
      errors.mock.restore();
      warnings.mock.restore();
      await receiver.close();
    }
  }
);

test(
  "an unavailable collector cannot prevent bounded shutdown",
  { timeout: 10_000 },
  async () => {
    const receiver = await collector();
    await receiver.close();
    const output: unknown[][] = [];

    const errors = mock.method(console, "error", (...args: unknown[]) => {
      output.push(args);
    });

    const telemetry = new PostHogTelemetry(
      configuration({
        POSTHOG_HOST: receiver.host,
        POSTHOG_PROJECT_TOKEN: "synthetic-project-token",
      })
    );

    try {
      telemetry.capture({ event: "API_STARTED", level: "info" });
      const started = performance.now();
      await assert.doesNotReject(telemetry.onApplicationShutdown());
      assert.ok(performance.now() - started < 6000);
      assert.deepEqual(output, []);
    } finally {
      await telemetry.onApplicationShutdown();
      errors.mock.restore();
    }
  }
);

for (const partialBody of [false, true]) {
  test(
    `shutdown closes a collector stalled ${partialBody ? "in an error body" : "before headers"} without late requests or logs`,
    { timeout: 5000 },
    async () => {
      const activity = new EventTarget();
      let requests = 0;

      const server = createServer((request, response) => {
        requests += 1;
        request.resume();

        if (partialBody) {
          response.writeHead(400, { "content-type": "application/json" });
          response.write('{"error":"synthetic-private-stalled-body');
        }

        request.socket.once("close", () =>
          activity.dispatchEvent(new Event("disconnected"))
        );
        activity.dispatchEvent(new Event("received"));
      });

      server.listen(0, "127.0.0.1");
      await once(server, "listening");
      const { port } = z.object({ port: z.number() }).parse(server.address());
      const output: unknown[][] = [];

      const errors = mock.method(console, "error", (...args: unknown[]) => {
        output.push(args);
      });

      const warnings = mock.method(console, "warn", (...args: unknown[]) => {
        output.push(args);
      });

      const client = new PrivatePostHog("synthetic-project-token", {
        fetchRetryCount: 1,
        fetchRetryDelay: 20,
        flushAt: 1,
        flushInterval: 0,
        host: `http://127.0.0.1:${port}`,
        requestTimeout: 1000,
      });

      const received = once(activity, "received");

      const disconnected = once(activity, "disconnected", {
        signal: AbortSignal.timeout(2000),
      });

      try {
        client.capture({
          distinctId: requestId,
          event: "API_STARTED",
          properties: { $process_person_profile: false },
        });

        await received;
        const started = performance.now();
        await client.shutdown(100);
        assert.ok(performance.now() - started < 500);
        const completedRequests = requests;
        await disconnected;
        await delay(150);
        assert.equal(requests, completedRequests);
        assert.equal(requests, 1);
        assert.deepEqual(output, []);
      } finally {
        await client.shutdown(100);
        server.closeAllConnections();
        await promisify(server.close.bind(server))();
        errors.mock.restore();
        warnings.mock.restore();
      }
    }
  );
}
