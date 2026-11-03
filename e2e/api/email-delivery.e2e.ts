import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { promisify } from "node:util";

import { readConfig } from "@api/config";
import { HttpEmailDelivery } from "@authentication/integrations/email/http-email.delivery";
import { ApiLogger } from "@observability/api-logger";
import { ApiMetrics } from "@observability/api-metrics";
import { RuntimeTelemetry } from "@observability/runtime-telemetry";
import { serverPort } from "@tools/mail-sink";
import { afterAll, beforeAll, describe, expect, test } from "e2e";
import { z } from "zod";

describe("Resend delivery over HTTP", { serial: true }, () => {
  type ProviderReply =
    | { id: string }
    | { message: string }
    | { accepted: boolean };

  const requests: { authorization: string | undefined; body: unknown }[] = [];
  let status = 200;
  let result: ProviderReply = { id: randomUUID() };

  const server = createServer(async (request, response) => {
    let body = "";

    for await (const chunk of request) {
      body += String(chunk);
    }

    requests.push({
      authorization: request.headers.authorization,
      body: JSON.parse(body),
    });
    response.writeHead(status, {
      "content-type": "text/plain",
      location: "/redirected",
    });
    response.end(JSON.stringify(result));
  });

  const token = "synthetic-resend-credential-for-testing";
  const link = "https://api.example.test/api/auth/verify-email?token=synthetic";

  const environment = () => ({
    API_URL: "https://api.example.test",
    AUTH_SECRET: "synthetic-authentication-secret-for-testing",
    DATABASE_URL: "postgresql://synthetic:synthetic@localhost/synthetic",
    EMAIL_DELIVERY_PROVIDER: "resend",
    EMAIL_DELIVERY_TOKEN: token,
    EMAIL_DELIVERY_URL: `http://127.0.0.1:${serverPort(server)}/emails`,
    EMAIL_FROM: "noreply@example.test",
    NODE_ENV: "test",
  });

  const delivery = () => {
    const config = readConfig(environment());

    const metrics = new ApiMetrics(
      config,
      () => Promise.resolve(),
      () => ({ idle: 0, maximum: 10, total: 0, waiting: 0 })
    );

    return new HttpEmailDelivery(
      config,
      new RuntimeTelemetry(config, metrics, new ApiLogger(config))
    );
  };

  beforeAll(async () => {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
  });
  afterAll(() => promisify(server.close.bind(server))());

  test("sends verification and recovery messages with the provider protocol", async () => {
    for (const kind of ["verification", "password-reset"] as const) {
      await delivery().deliver({
        kind,
        recipient: "recipient@example.test",
        url: link,
      });
      const request = requests.at(-1);
      expect(request?.authorization).toBe(`Bearer ${token}`);

      const body = z
        .strictObject({
          from: z.literal("noreply@example.test"),
          subject: z.string(),
          text: z.string(),
          to: z.tuple([z.literal("recipient@example.test")]),
        })
        .parse(request?.body);

      expect(body.subject).toBe(
        kind === "verification"
          ? "Verify your Gloups email"
          : "Reset your Gloups password"
      );
      expect(body.text.includes(link)).toBe(true);
      expect(body.text.includes(token)).toBe(false);
    }
  });

  test("rejects provider errors and successful responses without a message ID", async () => {
    for (const failure of [
      { payload: { message: "unavailable" }, statusCode: 503 },
      { payload: { accepted: true }, statusCode: 200 },
    ]) {
      status = failure.statusCode;
      result = failure.payload;
      const count = requests.length;

      await assert.rejects(
        delivery().deliver({
          kind: "verification",
          recipient: "recipient@example.test",
          url: link,
        }),
        { message: "Email delivery unavailable" }
      );
      expect(requests.length).toBe(count + 1);
    }
  });

  test("refuses redirects instead of forwarding delivery credentials", async () => {
    status = 307;
    const count = requests.length;
    await assert.rejects(
      delivery().deliver({
        kind: "password-reset",
        recipient: "recipient@example.test",
        url: link,
      }),
      { message: "Email delivery unavailable" }
    );
    expect(requests.length).toBe(count + 1);
  });

  test("requires a sender and encrypted delivery in production", () => {
    assert.throws(
      () => readConfig({ ...environment(), EMAIL_FROM: undefined }),
      { message: "EMAIL_FROM is required for Resend" }
    );
    assert.throws(
      () => readConfig({ ...environment(), NODE_ENV: "production" }),
      { message: "Production API and email delivery require HTTPS" }
    );
  });
});
