/* oxlint-disable max-classes-per-file -- Controller fixtures exercise actual route conflicts and HTTP dispatch. */
import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";

import { AppModule } from "@api/app.module";
import { ApiConfig, readConfig } from "@api/config";
import {
  configureHttpApplication,
  httpApplicationOptions,
} from "@api/http-application";
import { apiErrorSchema } from "@gloups/contracts";
import { Controller, Get, Post } from "@nestjs/common";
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

@Controller("synthetic")
class HttpFixture {
  readonly value = "synthetic private failure";

  @Get("ok")
  get() {
    return this.value;
  }

  @Post("ok")
  post() {
    return this.value;
  }

  @Get("failure")
  fail() {
    throw new Error(this.value);
  }
}

@Controller("synthetic")
class DuplicateFixture {
  readonly value = "duplicate";

  @Get("ok")
  get() {
    return this.value;
  }
}

const createApplication = async (
  environment: ApiConfig["NODE_ENV"],
  controllers: Type[] = [HttpFixture]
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
        provide: ApiConfig,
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
      ]);

      assert.deepEqual(
        responses.map((response) => response.status),
        [200, 201, 404, 503, 202, 503]
      );

      for (const response of responses) {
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
          .map(async (response) => apiErrorSchema.parse(await response.json()))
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
