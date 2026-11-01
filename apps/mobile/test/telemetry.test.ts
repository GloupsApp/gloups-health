import { test } from "bun:test";
import assert from "node:assert/strict";

import { mobileTelemetryEventSchema } from "@gloups/contracts";
import type { MobileTelemetryEvent } from "@gloups/contracts";
import { AccountApiError, createAccountClient } from "@gloups/contracts/client";
import { createObservedFetch } from "@mobile/telemetry-fetch";
import { telemetryOutcome } from "@mobile/telemetry-outcome";
import { createTelemetryQueue } from "@mobile/telemetry-queue";

const event: MobileTelemetryEvent = {
  name: "journey",
  operation: "account_refresh",
  outcome: "success",
  platform: "ios",
  release: "test.1",
  timestamp: "2026-11-01T12:00:00Z",
};

test("expected authentication outcomes stay separate from unexpected failures", () => {
  assert.equal(
    telemetryOutcome("INVALID_EMAIL_OR_PASSWORD"),
    "unauthenticated"
  );
  assert.equal(telemetryOutcome("EMAIL_NOT_VERIFIED"), "unauthenticated");
  assert.equal(telemetryOutcome("PROVIDER_CANCELLED"), "cancelled");
  assert.equal(telemetryOutcome("ACCESS_DENIED"), "cancelled");
  assert.equal(telemetryOutcome("SESSION_RETIRED"), "session_retired");
  assert.equal(telemetryOutcome("SERVICE_UNAVAILABLE"), "error");
  assert.equal(telemetryOutcome("UNEXPECTED_FAILURE"), "error");
  assert.equal(telemetryOutcome(), "error");
});

const scheduled = () => {
  const callbacks = new Map<ReturnType<typeof setTimeout>, () => void>();

  return {
    callbacks,
    cancel: (id: ReturnType<typeof setTimeout>) => {
      clearTimeout(id);
      callbacks.delete(id);
    },
    schedule: (onDeadline: () => void) => {
      const id = setTimeout(onDeadline, 60_000);
      id.unref();
      callbacks.set(id, onDeadline);

      return id;
    },
  };
};

const flushAttempts = async (
  queue: ReturnType<typeof createTelemetryQueue>,
  remaining: number
): Promise<void> => {
  if (remaining === 0) {
    return;
  }

  await queue.flush();
  await flushAttempts(queue, remaining - 1);
};

test("offline events are bounded, expire and retry without credentials", async () => {
  let now = 0;
  let offline = true;
  const bodies: string[] = [];
  const timers = scheduled();

  const queue = createTelemetryQueue({
    ...timers,
    endpoint: "https://api.example.test/api/telemetry/mobile",
    fetch: (_input, init) => {
      assert.equal(init?.credentials, "omit");
      assert.deepEqual(init.headers, { "content-type": "application/json" });
      bodies.push(String(init.body));

      if (offline) {
        return Promise.reject(new Error("Synthetic offline transport"));
      }

      return Promise.resolve(
        new Response('{"accepted":true}', { status: 202 })
      );
    },
    now: () => now,
  });

  for (let index = 0; index < 110; index += 1) {
    queue.enqueue(event);
  }

  assert.deepEqual(queue.stats(), {
    dropped: 10,
    pending: 100,
    sending: false,
  });
  await queue.flush();
  assert.equal(queue.stats().pending, 100);
  offline = false;
  await queue.flush();
  assert.equal(queue.stats().pending, 80);
  assert.equal(JSON.parse(bodies[1] ?? "{}").events.length, 20);
  now += 60 * 60 * 1000 + 1;
  await queue.flush();
  assert.deepEqual(queue.stats(), { dropped: 90, pending: 0, sending: false });
  assert.equal(timers.callbacks.size, 0);
  queue.stop();
});

test("telemetry stops retrying invalid batches and repeated transport failures", async () => {
  let status = 500;
  let sends = 0;

  const queue = createTelemetryQueue({
    ...scheduled(),
    endpoint: "https://api.example.test/api/telemetry/mobile",
    fetch: () => {
      sends += 1;

      return Promise.resolve(new Response(null, { status }));
    },
  });

  queue.enqueue(event);

  await flushAttempts(queue, 5);

  assert.equal(sends, 5);
  assert.deepEqual(queue.stats(), { dropped: 1, pending: 0, sending: false });
  status = 400;
  queue.enqueue(event);
  await queue.flush();
  assert.deepEqual(queue.stats(), { dropped: 2, pending: 0, sending: false });
  queue.stop();
});

test("network telemetry keeps only operation/status/duration/request ID", async () => {
  const observations: unknown[][] = [];
  const requestId = "e2f729bf-2045-4b32-84d3-d154e565ab93";

  const observed = createObservedFetch({
    fetch: () =>
      Promise.resolve(
        new Response("{}", { headers: { "x-request-id": requestId } })
      ),
    origin: "https://api.example.test",
    record: (...args) => {
      observations.push(args);
    },
  });

  await observed(
    "https://api.example.test/api/auth/sign-in/email?password=secret&email=synthetic%40example.test",
    {
      body: '{"password":"secret"}',
      headers: { Cookie: "session=secret" },
      method: "POST",
    }
  );
  assert.equal(observations.length, 1);
  assert.equal(observations[0]?.[1], "auth_sign_in");
  assert.equal(observations[0]?.[4], requestId);
  assert.doesNotMatch(
    JSON.stringify(observations),
    /secret|synthetic|password|Cookie/u
  );
  await observed(
    "https://api.example.test/api/auth/expo-authorization-proxy?oauthState=secret"
  );
  await observed(
    "https://api.example.test/api/auth/callback/google?code=secret"
  );
  await observed("https://provider.example.test/api/auth/sign-in/email");
  assert.equal(observations.length, 1);
});

test("server retry windows survive foreground/manual flush attempts", async () => {
  let now = 0;
  let sends = 0;

  const queue = createTelemetryQueue({
    ...scheduled(),
    endpoint: "https://api.example.test/api/telemetry/mobile",
    fetch: () => {
      sends += 1;

      return Promise.resolve(
        new Response('{"accepted":true}', {
          headers: { "retry-after": "60" },
          status: sends === 1 ? 429 : 202,
        })
      );
    },
    now: () => now,
  });

  queue.enqueue(event);
  await queue.flush();
  await queue.flush();
  now = 59_000;
  await queue.flush();
  assert.equal(sends, 1);
  assert.equal(queue.stats().dropped, 0);
  now = 60_000;
  await queue.flush();
  assert.equal(sends, 2);
  assert.equal(queue.stats().pending, 0);
  queue.stop();
});

test("in-flight batches count toward capacity and a stopped queue never reappears", async () => {
  const request = Promise.withResolvers<Response>();

  const queue = createTelemetryQueue({
    ...scheduled(),
    endpoint: "https://api.example.test/api/telemetry/mobile",
    fetch: () => request.promise,
  });

  for (let index = 0; index < 100; index += 1) {
    queue.enqueue(event);
  }

  const sending = queue.flush();
  assert.equal(queue.canEnqueue(), false);
  queue.enqueue(event);
  assert.equal(queue.stats().pending, 80);
  assert.equal(queue.stats().dropped, 1);
  queue.stop();
  request.reject(new Error("Synthetic offline response after cleanup"));
  await sending;
  assert.deepEqual(queue.stats(), { dropped: 1, pending: 0, sending: false });
});

test("instrumentation failures preserve fetch results and lifecycle cancellations", async () => {
  const response = new Response("{}");

  const observed = createObservedFetch({
    fetch: () => Promise.resolve(response),
    origin: "https://api.example.test",
    record: () => {
      throw new Error("Synthetic recorder failure");
    },
  });

  assert.equal(await observed("https://api.example.test/api/me"), response);

  let outcome = "";
  const failure = new Error("Synthetic abort");

  const cancelled = createObservedFetch({
    fetch: () => Promise.reject(failure),
    origin: "https://api.example.test",
    record: (_name, _operation, value) => {
      outcome = value;
    },
  });

  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    cancelled("https://api.example.test/api/me", { signal: controller.signal }),
    (error) => error === failure
  );
  assert.equal(outcome, "cancelled");
});

test("strict telemetry schema rejects raw payloads and account client preserves correlation", async () => {
  assert.equal(
    mobileTelemetryEventSchema.safeParse({
      ...event,
      email: "synthetic@example.test",
    }).success,
    false
  );
  assert.equal(
    mobileTelemetryEventSchema.safeParse({
      ...event,
      operation: "/api/reset?token=secret",
    }).success,
    false
  );
  const requestId = "e2f729bf-2045-4b32-84d3-d154e565ab93";

  const client = createAccountClient(
    "https://api.example.test",
    () => Promise.resolve("synthetic-cookie"),
    {
      fetch: (input) => {
        const request = new Request(input);
        assert.equal(request.headers.get("Cookie"), "synthetic-cookie");

        return Promise.resolve(
          Response.json(
            { error: { code: "AUTH_REQUIRED", requestId } },
            {
              headers: { "content-type": "application/json" },
              status: 401,
            }
          )
        );
      },
    }
  );

  await assert.rejects(
    client.current(),
    (error) =>
      error instanceof AccountApiError &&
      error.requestId === requestId &&
      error.status === 401
  );
});
