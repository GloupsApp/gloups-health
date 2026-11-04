import "reflect-metadata";
import { randomUUID } from "node:crypto";
import { mock } from "node:test";

import { ResolveAccountHandler } from "@accounts/commands/resolve-account.handler";
import { GetCurrentAccountHandler } from "@accounts/queries/get-current-account.handler";
import { API_CONFIG } from "@api/api-config.module";
import { AppModule } from "@api/app.module";
import type { ApiConfig } from "@api/config";
import {
  configureHttpApplication,
  httpApplicationOptions,
} from "@api/http-application";
import { Public } from "@api/public-route.decorator";
import { accountQuerySchema } from "@gloups/shared/contracts";
import { Controller, Get, Inject, Query, StreamableFile } from "@nestjs/common";
import { NodeAdapter } from "@nestjs/platform-node";
import type {
  NestNodeApplication,
  NodeRequest,
  NodeResponse,
} from "@nestjs/platform-node";
import { Test } from "@nestjs/testing";
import { z } from "zod";

const sensitiveOutput = "synthetic-private-response-value";

const account = {
  account: { id: randomUUID() },
  user: {
    email: "schema@example.test",
    emailVerified: true,
    name: "Schema boundary",
  },
};

const modeSchema = z.enum([
  "valid",
  "null",
  "undefined",
  "string",
  "number",
  "empty-array",
  "account-array",
  "stream",
  "extra-field",
  "extra-account-field",
  "extra-user-field",
  "invalid-field",
]);

const responses = {
  "account-array": () => [account],
  "empty-array": () => [],
  "extra-account-field": () => ({
    ...account,
    account: { ...account.account, privateField: sensitiveOutput },
  }),
  "extra-field": () => ({ ...account, privateField: sensitiveOutput }),
  "extra-user-field": () => ({
    ...account,
    user: { ...account.user, privateField: sensitiveOutput },
  }),
  "invalid-field": () => ({
    ...account,
    user: { ...account.user, email: sensitiveOutput },
  }),
  null: () => null,
  number: () => 42,
  stream: () => new StreamableFile(Buffer.from(sensitiveOutput)),
  string: () => sensitiveOutput,
  valid: () => account,
};

const SCHEMA_FIXTURE = Symbol("SCHEMA_FIXTURE");

const state = {
  acceptQuery: (query: Record<string, never>) => ({ accepted: true, query }),
  admissions: 0,
  currentAccount() {
    if (this.mode === "undefined") {
      return Promise.resolve();
    }

    return Promise.resolve(responses[this.mode]());
  },
  mode: modeSchema.parse("valid"),
  resolveAccount() {
    this.admissions += 1;

    return Promise.resolve({
      identity: { ...account.user, id: "synthetic-schema-identity" },
      owner: { accountId: account.account.id },
    });
  },
};

@Controller("__fixture/schema")
@Public()
class SchemaFixtureController {
  private readonly fixture: typeof state;

  constructor(@Inject(SCHEMA_FIXTURE) fixture: typeof state) {
    this.fixture = fixture;
  }

  @Get("query")
  query(@Query({ schema: accountQuerySchema }) query: Record<string, never>) {
    return this.fixture.acceptQuery(query);
  }

  @Get("admissions")
  admissions() {
    return { count: this.fixture.admissions };
  }
}

const fixture = await Test.createTestingModule({
  controllers: [SchemaFixtureController],
  imports: [AppModule],
  providers: [{ provide: SCHEMA_FIXTURE, useValue: state }],
}).compile();

mock.method(fixture.get(ResolveAccountHandler), "execute", () =>
  state.resolveAccount()
);

mock.method(fixture.get(GetCurrentAccountHandler), "execute", () =>
  state.currentAccount()
);

const app = fixture.createNestApplication<NestNodeApplication>(
  new NodeAdapter(),
  httpApplicationOptions
);

const config = app.get<ApiConfig>(API_CONFIG);

configureHttpApplication(app);

app.use((request: NodeRequest, _response: NodeResponse, next: () => void) => {
  state.mode = modeSchema.parse(
    request.headers["x-synthetic-response"] ?? "valid"
  );
  next();
});

app.enableShutdownHooks();

await app.listen(config.PORT, config.API_HOST);
