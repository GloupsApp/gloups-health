import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { startHarness, waitFor } from "@e2e/api/harness";
import {
  apiErrorSchema,
  mobileTelemetryAcceptedSchema,
} from "@gloups/shared/contracts";
import { afterAll, beforeAll, describe, expect, test } from "e2e";

const event = () => ({
  durationMs: 125,
  name: "js_error",
  operation: "render_js",
  outcome: "error",
  platform: "ios",
  release: "1.0.0+synthetic",
  requestId: randomUUID(),
  timestamp: new Date().toISOString(),
});

interface UnvalidatedTelemetryBatch {
  events?: readonly unknown[];
  schemaVersion?: number;
  data?: string;
}

describe("bounded anonymous mobile telemetry", { serial: true }, () => {
  let fixture: Awaited<ReturnType<typeof startHarness>> | undefined;

  const harness = () => {
    assert.ok(fixture, "The telemetry fixture must be running");

    return fixture;
  };

  const send = (body: UnvalidatedTelemetryBatch, client = "198.51.100.20") =>
    fetch(`${harness().url}/api/telemetry/mobile`, {
      body: JSON.stringify(body),
      headers: {
        "cf-connecting-ip": client,
        "content-type": "application/json",
      },
      method: "POST",
    });

  beforeAll(async () => {
    fixture = await startHarness({ trustCloudflareProxy: true });
  });
  afterAll(async () => {
    await fixture?.close();
  });

  test("accepts credential-free events and correlates them without unbounded metric labels", async () => {
    const sample = event();
    const response = await send({ events: [sample], schemaVersion: 1 });
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchSchema(mobileTelemetryAcceptedSchema);
    const requestId = response.headers.get("x-request-id");
    assert.ok(requestId);
    expect(requestId).not.toBe(sample.requestId);

    const metrics = await (
      await fetch(`${harness().metricsUrl}/metrics`)
    ).text();

    expect(metrics.includes("gloups_mobile_events_total{")).toBe(true);
    expect(metrics.includes('operation="render_js"')).toBe(true);
    expect(metrics.includes(sample.release)).toBe(false);
    expect(metrics.includes(sample.requestId)).toBe(false);
    expect(metrics.includes(requestId)).toBe(false);

    await waitFor(() =>
      Promise.resolve(harness().diagnostics().includes(sample.requestId))
    );

    const records = harness()
      .diagnostics()
      .split("\n")
      .filter((line) => line.includes('"event":"MOBILE_EVENT"'))
      .map((line: string) => JSON.parse(line));

    expect(records.some((record) => record.request_id === requestId)).toBe(
      true
    );
    expect(
      records.some((record) => record.related_request_id === sample.requestId)
    ).toBe(true);
  });

  test("rejects identifiers, free text, unknown dimensions and oversized batches", async () => {
    const secret = `private-${randomUUID()}@example.test`;

    for (const body of [
      { events: [{ ...event(), email: secret }], schemaVersion: 1 },
      { events: [{ ...event(), message: secret }], schemaVersion: 1 },
      { events: [{ ...event(), operation: secret }], schemaVersion: 1 },
      { events: [{ ...event(), durationMs: -1 }], schemaVersion: 1 },
      { events: Array.from({ length: 21 }, event), schemaVersion: 1 },
      { events: [], schemaVersion: 1 },
      { events: [event()], schemaVersion: 2 },
    ]) {
      const response = await send(body, "198.51.100.21");
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchSchema(apiErrorSchema);
    }

    const oversized = await send({ data: "x".repeat(17_000) }, "198.51.100.21");
    expect(oversized.status).toBe(413);

    const streamedOptions: RequestInit & { duplex: "half" } = {
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(8192));
          controller.enqueue(new Uint8Array(8193));
          controller.close();
        },
      }),
      duplex: "half",
      headers: {
        "cf-connecting-ip": "198.51.100.21",
        "content-type": "application/json",
      },
      method: "POST",
    };

    const streamed = await fetch(
      `${harness().url}/api/telemetry/mobile`,
      streamedOptions
    );

    expect(streamed.status).toBe(413);
    expect(await streamed.json()).toMatchSchema(apiErrorSchema);
    expect(harness().diagnostics().includes(secret)).toBe(false);

    const metrics = await (
      await fetch(`${harness().metricsUrl}/metrics`)
    ).text();

    expect(metrics.includes(secret)).toBe(false);
  });

  test("enforces per-source admission without blocking health or account routes", async () => {
    const payload = { events: [event()], schemaVersion: 1 };

    for (let attempt = 0; attempt < 30; attempt += 1) {
      expect((await send(payload, "198.51.100.22")).status).toBe(202);
    }

    const limited = await send(payload, "198.51.100.22");
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("60");
    expect(await limited.json()).toMatchSchema(apiErrorSchema);
    expect((await send(payload, "198.51.100.23")).status).toBe(202);
    expect((await fetch(`${harness().url}/healthz`)).status).toBe(200);
    expect((await fetch(`${harness().url}/api/me`)).status).toBe(401);
  });
});
