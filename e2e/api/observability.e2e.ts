import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { promisify } from "node:util";

import { startHarness, waitFor } from "@e2e/api/harness";
import { apiErrorSchema } from "@gloups/contracts";
import { serverPort } from "@tools/mail-sink";
import { afterAll, beforeAll, describe, expect, test } from "e2e";
import { z } from "zod";

const exportedSpan = z.object({
  attributes: z
    .array(
      z.object({ key: z.string(), value: z.record(z.string(), z.unknown()) })
    )
    .optional(),
  name: z.string(),
  parentSpanId: z.string().optional(),
  spanId: z.string(),
  traceId: z.string(),
});

const exportBatch = z.object({
  resourceSpans: z.array(
    z.object({
      scopeSpans: z.array(z.object({ spans: z.array(exportedSpan) })),
    })
  ),
});

describe(
  "correlated operational telemetry over real HTTP and PostgreSQL",
  { serial: true },
  () => {
    type Harness = Awaited<ReturnType<typeof startHarness>>;

    let harness: Harness | undefined;
    const batches: z.infer<typeof exportBatch>[] = [];
    const payloads: string[] = [];

    const collector = createServer(async (request, response) => {
      let text = "";

      for await (const chunk of request) {
        text += String(chunk);
      }

      payloads.push(text);
      const batch = exportBatch.safeParse(JSON.parse(text));

      if (!batch.success) {
        response.writeHead(400).end("{}");

        return;
      }

      batches.push(batch.data);
      response.setHeader("content-type", "application/json");
      response.end("{}");
    });

    const fixture = () => {
      assert.ok(harness);

      return harness;
    };

    const spans = () =>
      batches.flatMap((batch) =>
        batch.resourceSpans.flatMap((resource) =>
          resource.scopeSpans.flatMap((scope) => scope.spans)
        )
      );

    beforeAll(async () => {
      collector.listen(0, "127.0.0.1");
      await once(collector, "listening");
      harness = await startHarness({
        traceEndpoint: `http://127.0.0.1:${serverPort(collector)}/v1/traces`,
      });
    });
    afterAll(async () => {
      try {
        await harness?.close();
      } finally {
        await promisify(collector.close.bind(collector))();
      }
    });
    test("generates request IDs for auth, CORS and contract errors and rejects forged IDs", async () => {
      const forged = randomUUID();

      const response = await fetch(`${fixture().url}/api/me`, {
        headers: { "x-request-id": forged },
      });

      const error = apiErrorSchema.parse(await response.json());
      const requestId = z.uuid().parse(response.headers.get("x-request-id"));
      expect(requestId === forged).toBe(false);
      expect(error.error.requestId).toBe(requestId);
      const auth = await fetch(`${fixture().url}/api/auth/providers`);
      expect(z.uuid().safeParse(auth.headers.get("x-request-id")).success).toBe(
        true
      );

      const cors = await fetch(`${fixture().url}/api/me`, {
        headers: {
          "access-control-request-method": "GET",
          origin: fixture().url,
        },
        method: "OPTIONS",
      });

      expect(z.uuid().safeParse(cors.headers.get("x-request-id")).success).toBe(
        true
      );
      await waitFor(() => fixture().diagnostics().includes(requestId));
    });
    test("exports linked server, email and PostgreSQL spans without tokens, SQL or identity", async () => {
      const email = `${randomUUID()}@example.test`;
      const password = `Synthetic-${randomUUID()}`;
      const secret = randomUUID();

      const response = await fetch(
        `${fixture().url}/api/auth/sign-up/email?private=${secret}`,
        {
          body: JSON.stringify({
            email,
            name: "Synthetic telemetry",
            password,
          }),
          headers: {
            baggage: `private=${secret}`,
            "content-type": "application/json",
            origin: fixture().url,
            traceparent: `00-${randomUUID().replaceAll("-", "")}-${randomUUID().replaceAll("-", "").slice(0, 16)}-01`,
            tracestate: `private=${secret}`,
          },
          method: "POST",
        }
      );

      expect(response.status).toBe(200);
      const requestId = z.uuid().parse(response.headers.get("x-request-id"));
      await fetch(`${fixture().url}/api/auth/callback/google?code=${secret}`, {
        redirect: "manual",
      });
      await waitFor(() => {
        const server = spans().find(
          (span) => span.name === "POST /api/auth/sign-up/email"
        );

        return Boolean(
          server &&
          spans().some(
            (span) =>
              span.traceId === server.traceId &&
              span.name.startsWith("postgresql.")
          ) &&
          spans().some(
            (span) =>
              span.traceId === server.traceId &&
              span.name === "email.verification"
          )
        );
      });

      const server = spans().find(
        (span) => span.name === "POST /api/auth/sign-up/email"
      );

      assert.ok(server);

      for (const operation of ["postgresql.select", "postgresql.connect"]) {
        expect(
          spans().some(
            (span) => span.traceId === server.traceId && span.name === operation
          )
        ).toBe(true);
      }

      const emailSpan = spans().find(
        (span) =>
          span.traceId === server.traceId && span.name === "email.verification"
      );

      assert.ok(emailSpan);

      // Better Auth adds its own operation and handler spans around delivery.
      // Require a complete, acyclic ancestry chain back to this exact request.
      const ancestors = new Set<string>();
      let current = emailSpan;

      while (current.spanId !== server.spanId) {
        expect(ancestors.has(current.spanId)).toBe(false);
        ancestors.add(current.spanId);

        const { parentSpanId } = current;

        const parent = spans().find(
          (span) =>
            span.traceId === server.traceId && span.spanId === parentSpanId
        );

        assert.ok(parent, `Missing exported parent for ${current.name}`);
        current = parent;
      }

      expect(ancestors.size > 0).toBe(true);
      await waitFor(() => fixture().diagnostics().includes(server.traceId));
      const logs = fixture().diagnostics();
      expect(logs.includes(requestId)).toBe(true);
      const evidence = `${payloads.join("\n")}\n${logs}`;

      for (const sensitive of [
        email,
        password,
        secret,
        fixture().mailToken,
        fixture().sink.messages[0]?.url ?? "missing",
        "db.statement",
        "db.query.text",
        "http.url",
        "url.full",
        "exception.message",
        "exception.stacktrace",
      ]) {
        expect(evidence.includes(sensitive)).toBe(false);
      }

      const metrics = await (
        await fetch(`${fixture().metricsUrl}/metrics`)
      ).text();

      expect(metrics.includes('route="/api/auth/providers"')).toBe(true);
      expect(metrics.includes('route="/api/auth/callback/:provider"')).toBe(
        true
      );
      expect(
        metrics.includes(
          'gloups_api_database_pool_connections{state="maximum"} 10'
        )
      ).toBe(true);
      expect(
        metrics.includes(
          'gloups_api_dependency_operations_total{dependency="email",operation="verification",provider="http",outcome="success"} 1'
        )
      ).toBe(true);
    });
    test("records provider delivery failures even when recovery intentionally returns HTTP 200", async () => {
      fixture().sink.setAccepting(false);
      const email = fixture().sink.messages[0]?.recipient;
      assert.ok(email);

      const response = await fetch(
        `${fixture().url}/api/auth/request-password-reset`,
        {
          body: JSON.stringify({ email }),
          headers: {
            "content-type": "application/json",
            origin: fixture().url,
          },
          method: "POST",
        }
      );

      expect(response.status).toBe(200);

      const metrics = await (
        await fetch(`${fixture().metricsUrl}/metrics`)
      ).text();

      expect(
        metrics.includes(
          'gloups_api_dependency_operations_total{dependency="email",operation="password-reset",provider="http",outcome="error"} 1'
        )
      ).toBe(true);
      await waitFor(() =>
        fixture().diagnostics().includes('"event":"AUTH_EMAIL_DELIVERY_FAILED"')
      );
      expect(fixture().diagnostics().includes(email)).toBe(false);
    });
  }
);
