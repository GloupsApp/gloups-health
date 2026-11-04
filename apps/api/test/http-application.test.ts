import "reflect-metadata";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import {
  createServer,
  request as httpRequest,
  IncomingMessage,
} from "node:http";
import { mock, test } from "node:test";
import { promisify } from "node:util";

import { DuplicateFixture } from "@api-test/http/duplicate-fixture";
import { HttpFixture } from "@api-test/http/http-fixture";
import { API_CONFIG } from "@api/api-config.module";
import { AppModule } from "@api/app.module";
import { readConfig } from "@api/config";
import type { ApiConfig } from "@api/config";
import {
  configureHttpApplication,
  httpApplicationOptions,
} from "@api/http-application";
import { apiErrorSchema } from "@gloups/contracts";
import type { Provider, Type } from "@nestjs/common";
import { MODULE_METADATA } from "@nestjs/common/constants";
import { APP_FILTER } from "@nestjs/core";
import { NodeAdapter } from "@nestjs/platform-node";
import type {
  NestNodeApplication,
  NodeRequest,
  NodeResponse,
} from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { ApiLogger } from "@observability/api-logger";
import { ApiMetrics } from "@observability/api-metrics";
import { OperationalTelemetry } from "@observability/public";
import { RuntimeTelemetry } from "@observability/runtime-telemetry";
import { z } from "zod";

const createApplication = async (
  environment: ApiConfig["NODE_ENV"],
  controllers: Type[] = [HttpFixture],
  telemetry?: OperationalTelemetry
) => {
  // SAFETY: AppModule's @Module decorator stores its provider array under Nest's PROVIDERS metadata key.
  const providers = Reflect.getMetadata(
    MODULE_METADATA.PROVIDERS,
    AppModule
  ) as Provider[];

  const filters = providers.filter(
    (provider) => "provide" in provider && provider.provide === APP_FILTER
  );

  assert.equal(
    filters.length,
    1,
    "AppModule must register its global HTTP filter"
  );

  const module = await Test.createTestingModule({
    controllers,
    providers: [
      ...filters,
      {
        provide: OperationalTelemetry,
        useValue:
          telemetry ??
          ({
            dependency: (_observation, action) => action(),
            failure: (component) => {
              assert.equal(component, "api");
            },
            observe: (_request, response, next) => {
              response.setHeader("x-request-id", randomUUID());
              next();
            },
            recordInference: () =>
              assert.fail("Unexpected inference event in HTTP fixture"),
            recordMobile: () =>
              assert.fail("Unexpected mobile telemetry in HTTP fixture"),
            requestId: randomUUID,
            reserveInference: () =>
              assert.fail("Unexpected inference reservation in HTTP fixture"),
            settleInference: () =>
              assert.fail("Unexpected inference settlement in HTTP fixture"),
            started: () =>
              assert.fail("Unexpected startup event in HTTP fixture"),
          } satisfies OperationalTelemetry),
      },
      {
        provide: API_CONFIG,
        useValue: readConfig({
          API_URL: "https://api.example.test",
          AUTH_SECRET: "synthetic-http-secret-".repeat(2),
          DATABASE_URL: "postgresql://synthetic:synthetic@127.0.0.1:1/http",
          EMAIL_DELIVERY_TOKEN: "synthetic-delivery-token-".repeat(2),
          EMAIL_DELIVERY_URL: "https://delivery.example.test/messages",
          NODE_ENV: environment,
        }),
      },
    ],
  }).compile();

  const app = module.createNestApplication<NestNodeApplication>(
    new NodeAdapter(),
    httpApplicationOptions
  );

  configureHttpApplication(app);
  app.use((request: NodeRequest, response: NodeResponse, next: () => void) => {
    if (request.url === "/middleware-response") {
      response.status(202).send("synthetic middleware");
    } else if (request.url === "/middleware-failure") {
      throw new Error("synthetic private middleware failure");
    } else {
      return next();
    }
  });

  return app;
};

test("shared HTTP options reject duplicate controller routes during initialization", async () => {
  const app = await createApplication("test", [HttpFixture, DuplicateFixture]);

  try {
    await assert.rejects(app.init(), /Duplicate route.*GET.*synthetic\/ok/su);
  } finally {
    await app.close();
  }
});

for (const environment of ["development", "test", "production"] as const) {
  test(`shared HTTP configuration protects every response in ${environment}`, async () => {
    const app = await createApplication(environment);

    try {
      await app.listen(0, "127.0.0.1");
      const origin = await app.getUrl();

      const responses = await Promise.all([
        fetch(`${origin}/synthetic/ok`),
        fetch(`${origin}/synthetic/ok`, { method: "POST" }),
        fetch(`${origin}/missing`),
        fetch(`${origin}/synthetic/failure`),
        fetch(`${origin}/middleware-response`),
        fetch(`${origin}/middleware-failure`),
        fetch(`${origin}/synthetic/ok`, {
          headers: {
            "Access-Control-Request-Method": "GET",
            Origin: "https://api.example.test",
          },
          method: "OPTIONS",
        }),
      ]);

      assert.deepEqual(
        responses.map((response) => response.status),
        [200, 201, 404, 503, 202, 503, 204]
      );

      for (const response of responses) {
        assert.ok(
          z.uuid().safeParse(response.headers.get("x-request-id")).success
        );
        assert.equal(response.headers.get("x-content-type-options"), "nosniff");
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal(
          response.headers.has("strict-transport-security"),
          environment === "production"
        );
        assert.equal(
          response.headers
            .get("content-security-policy")
            ?.includes("upgrade-insecure-requests"),
          environment === "production"
        );
      }

      const errors = await Promise.all(
        responses
          .filter((response) => response.status >= 400)
          .map(async (response) => {
            const body = apiErrorSchema.parse(await response.json());
            assert.equal(
              body.error.requestId,
              response.headers.get("x-request-id")
            );

            return body;
          })
      );

      const bodies = await Promise.all(
        responses
          .filter((response) => response.status < 400)
          .map((response) => response.text())
      );

      assert.deepEqual(bodies, [
        "synthetic private failure",
        "synthetic private failure",
        "synthetic middleware",
        "",
      ]);

      assert.deepEqual(
        errors.map(({ error }) => error.code),
        ["NOT_FOUND", "SERVICE_UNAVAILABLE", "SERVICE_UNAVAILABLE"]
      );
      assert.ok(!JSON.stringify(errors).includes("synthetic private"));
    } finally {
      await app.close();
    }
  });
}

const unusedPort = async () => {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    return z.object({ port: z.number() }).parse(server.address()).port;
  } finally {
    await promisify(server.close.bind(server))();
  }
};

test("native router rejections retain correlation, bounded metrics and private logs", async () => {
  const metricsPort = await unusedPort();

  const config = readConfig({
    API_URL: "https://api.example.test",
    AUTH_SECRET: "synthetic-http-secret-".repeat(2),
    DATABASE_URL: "postgresql://synthetic:synthetic@127.0.0.1:1/http",
    EMAIL_DELIVERY_TOKEN: "synthetic-delivery-token-".repeat(2),
    EMAIL_DELIVERY_URL: "https://delivery.example.test/messages",
    METRICS_PORT: String(metricsPort),
    NODE_ENV: "production",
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

  const app = await createApplication("production", [HttpFixture], telemetry);
  const output: string[] = [];
  const originalWrite = process.stdout.write.bind(process.stdout);

  const stdout = mock.method(
    process.stdout,
    "write",
    (chunk: string | Uint8Array) => {
      const value = String(chunk);

      if (value.startsWith("{")) {
        output.push(value);

        return true;
      }

      return originalWrite(chunk);
    }
  );

  try {
    await metrics.onApplicationBootstrap();
    await app.listen(0, "127.0.0.1");
    const awaitedOrigin = await app.getUrl();
    const forged = randomUUID();

    const request = httpRequest(awaitedOrigin, {
      headers: { "x-request-id": forged },
      path: "/synthetic-private-path/%zz?token=synthetic-private-token",
    });

    const received = once(request, "response");
    request.setTimeout(5000, () =>
      request.destroy(new Error("Synthetic request timed out"))
    );
    request.end();
    const [message] = await received;
    const response = z.instanceof(IncomingMessage).parse(message);
    const requestId = z.uuid().parse(response.headers["x-request-id"]);
    assert.notEqual(requestId, forged);
    assert.equal(response.statusCode, 400);
    assert.equal(response.headers["x-content-type-options"], "nosniff");
    assert.equal(response.headers["cache-control"], "no-store");
    assert.ok(response.headers["strict-transport-security"]);
    assert.ok(response.headers["content-security-policy"]);

    let body = "";

    for await (const chunk of response) {
      body += String(chunk);
    }

    const error = apiErrorSchema.parse(JSON.parse(body));
    assert.equal(error.error.code, "INVALID_REQUEST");
    assert.equal(error.error.requestId, requestId);

    const scrape = await fetch(`http://127.0.0.1:${metricsPort}/metrics`);
    const values = await scrape.text();
    assert.ok(
      values.includes(
        'gloups_api_http_requests_total{method="GET",route="unmatched",status_code="400"} 1'
      )
    );

    const records = output
      .join("")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));

    const completed = records.find((record) => record.request_id === requestId);
    assert.equal(completed?.event, "HTTP_COMPLETED");
    assert.equal(completed.route, "unmatched");
    assert.equal(completed.status_code, 400);
    assert.doesNotMatch(output.join(""), /synthetic-private|%zz|token=/u);
    assert.doesNotMatch(values, /synthetic-private|%zz|token=/u);
  } finally {
    stdout.mock.restore();
    await app.close();
    await metrics.onModuleDestroy();
  }
});
