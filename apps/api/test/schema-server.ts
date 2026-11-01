// Disposable response boundary for Army; never imported by the production entry point.
import "reflect-metadata";
import { randomUUID } from "node:crypto";

import { ResolveAccountService } from "@accounts/commands/resolve-account.service";
import { GetCurrentAccountService } from "@accounts/queries/get-current-account.service";
import { AppModule } from "@api/app.module";
import { ApiConfig } from "@api/config";
import {
  configureHttpApplication,
  httpApplicationOptions,
} from "@api/http-application";
import { Public } from "@api/public-route.decorator";
import { accountQuerySchema } from "@gloups/contracts";
import { Controller, Get, Query, StreamableFile } from "@nestjs/common";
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
  undefined: () => {
    // Deliberately omit the response value to exercise empty-output handling.
  },
  valid: () => account,
};

let mode = modeSchema.parse("valid");
let admissions = 0;

@Controller("__fixture/schema")
@Public()
class SchemaFixtureController {
  @Get("query")
  // oxlint-disable-next-line class-methods-use-this -- Nest invokes test route handlers as instance methods.
  query(@Query({ schema: accountQuerySchema }) query: Record<string, never>) {
    return { accepted: true, query };
  }

  @Get("admissions")
  // oxlint-disable-next-line class-methods-use-this -- Nest invokes test route handlers as instance methods.
  admissions() {
    return { count: admissions };
  }
}

const fixture = await Test.createTestingModule({
  controllers: [SchemaFixtureController],
  imports: [AppModule],
})
  .overrideProvider(ResolveAccountService)
  .useValue({
    execute: () => {
      admissions += 1;

      return Promise.resolve({
        ...account.user,
        id: "synthetic-schema-identity",
      });
    },
  })
  .overrideProvider(GetCurrentAccountService)
  .useValue({ execute: () => Promise.resolve(responses[mode]()) })
  .compile();

const app = fixture.createNestApplication<NestNodeApplication>(
  new NodeAdapter(),
  httpApplicationOptions
);

const config = app.get(ApiConfig);

configureHttpApplication(app);

app.use((request: NodeRequest, _response: NodeResponse, next: () => void) => {
  mode = modeSchema.parse(request.headers["x-synthetic-response"] ?? "valid");
  next();
});

app.enableShutdownHooks();

await app.listen(config.PORT, config.API_HOST);
