import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { promisify } from "node:util";
import { gunzipSync } from "node:zlib";

import { startHarness } from "@e2e/api/harness";
import { apiErrorSchema } from "@gloups/contracts";
import { serverPort } from "@tools/mail-sink";
import { afterAll, beforeAll, describe, expect, test } from "e2e";
import { z } from "zod";

const capturedEvent = z.object({
  distinct_id: z.string(),
  event: z.string(),
  properties: z.record(z.string(), z.unknown()),
});

const exportedSpan = z.object({
  name: z.string(),
  parentSpanId: z.string().optional(),
  spanId: z.string(),
  traceId: z.string(),
});

const traceBatch = z.object({
  resourceSpans: z.array(
    z.object({
      scopeSpans: z.array(z.object({ spans: z.array(exportedSpan) })),
    })
  ),
});

const requestProperties = z.object({
  $geoip_disable: z.literal(true),
  $process_person_profile: z.literal(false),
  environment: z.literal("test"),
  request_id: z.uuid(),
  route: z.string(),
  service: z.literal("gloups-api"),
  span_id: z.string(),
  status_code: z.number(),
  trace_id: z.string(),
});

describe(
  "PostHog correlation through the Nest application lifecycle",
  { serial: true },
  () => {
    type Harness = Awaited<ReturnType<typeof startHarness>>;

    let harness: Harness | undefined;
    const events: z.infer<typeof capturedEvent>[] = [];
    const traces: z.infer<typeof traceBatch>[] = [];
    const payloads: string[] = [];
    const collectorErrors: string[] = [];

    const collector = createServer(async (request, response) => {
      try {
        const chunks: Buffer[] = [];

        for await (const chunk of request) {
          chunks.push(Buffer.from(chunk));
        }

        const data = Buffer.concat(chunks);
        const compressed = request.headers["content-encoding"] === "gzip";

        const payload = (compressed ? gunzipSync(data) : data).toString(
          "utf-8"
        );

        payloads.push(payload);

        if (request.url === "/v1/traces") {
          traces.push(traceBatch.parse(JSON.parse(payload)));
        } else {
          const batch = z
            .object({ batch: z.array(capturedEvent) })
            .parse(JSON.parse(payload));

          events.push(...batch.batch);
        }

        response.writeHead(200, { "content-type": "application/json" });
        response.end("{}");
      } catch {
        collectorErrors.push("Invalid synthetic telemetry payload");
        response.writeHead(400).end("{}");
      }
    });

    beforeAll(async () => {
      collector.listen(0, "127.0.0.1");
      await once(collector, "listening");
      const host = `http://127.0.0.1:${serverPort(collector)}`;

      harness = await startHarness({
        posthogHost: host,
        posthogProjectToken: "synthetic-posthog-project-token",
        traceEndpoint: `${host}/v1/traces`,
      });
    });
    afterAll(async () => {
      try {
        await harness?.close();
      } finally {
        await promisify(collector.close.bind(collector))();
      }
    });

    test("drains isolated request events and matching OTLP spans on SIGTERM without exporting private data", async () => {
      assert.ok(harness);
      const fixture = harness;
      const sensitive = `synthetic-private-${randomUUID()}`;
      const email = `${randomUUID()}@example.test`;

      const operations = [
        {
          parentSpanId: randomBytes(8).toString("hex"),
          route: "/api/me",
          status: 401,
          traceId: randomBytes(16).toString("hex"),
        },
        {
          parentSpanId: randomBytes(8).toString("hex"),
          route: "/api/auth/ok",
          status: 200,
          traceId: randomBytes(16).toString("hex"),
        },
      ];

      const responses = await Promise.all(
        operations.map(async (operation) => {
          const target = new URL(operation.route, fixture.url);

          if (operation.route === "/api/auth/ok") {
            target.searchParams.set("private", sensitive);
            target.searchParams.set("email", email);
          }

          const response = await fetch(target, {
            headers: {
              baggage: `private=${sensitive}`,
              traceparent: `00-${operation.traceId}-${operation.parentSpanId}-01`,
              tracestate: `private=${sensitive}`,
              "x-posthog-distinct-id": sensitive,
              "x-posthog-session-id": sensitive,
              "x-private-context": sensitive,
            },
          });

          expect(response.status).toBe(operation.status);

          const requestId = z
            .uuid()
            .parse(response.headers.get("x-request-id"));

          if (operation.status === 401) {
            const error = apiErrorSchema.parse(await response.json());
            expect(error.error.requestId).toBe(requestId);
          } else {
            await response.text();
          }

          return { ...operation, requestId };
        })
      );

      expect(events.some((event) => event.event === "HTTP_COMPLETED")).toBe(
        false
      );
      await fixture.close();
      harness = undefined;

      const spans = traces.flatMap((batch) =>
        batch.resourceSpans.flatMap((resource) =>
          resource.scopeSpans.flatMap((scope) => scope.spans)
        )
      );

      expect(collectorErrors).toEqual([]);

      const completed = events.filter(
        (event) => event.event === "HTTP_COMPLETED"
      );

      expect(completed.length).toBe(2);

      for (const operation of responses) {
        const event = completed.find(
          (candidate) => candidate.distinct_id === operation.requestId
        );

        assert.ok(event);
        const properties = requestProperties.parse(event.properties);
        expect(properties.request_id).toBe(operation.requestId);
        expect(properties.route).toBe(operation.route);
        expect(properties.status_code).toBe(operation.status);
        expect(properties.trace_id).toBe(operation.traceId);

        const span = spans.find(
          (candidate) =>
            candidate.traceId === properties.trace_id &&
            candidate.spanId === properties.span_id
        );

        assert.ok(span);
        expect(span.name).toBe(`GET ${operation.route}`);
        expect(span.parentSpanId).toBe(operation.parentSpanId);
      }

      const evidence = `${payloads.join("\n")}\n${fixture.diagnostics()}`;

      for (const value of [
        sensitive,
        email,
        fixture.mailToken,
        "x-private-context",
        "http.url",
        "url.full",
        "$session_id",
        "$set",
      ]) {
        expect(evidence.includes(value)).toBe(false);
      }
    });
  }
);
