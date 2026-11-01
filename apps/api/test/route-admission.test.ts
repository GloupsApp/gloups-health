/* oxlint-disable max-classes-per-file -- Paired controller fixtures exercise class metadata and inherited route policies together. */
import "reflect-metadata";
import assert from "node:assert/strict";
import { test } from "node:test";

import { AccountAdmissionGuard } from "@accounts/account-admission.guard";
import { AppModule } from "@api/app.module";
import { ApiConfig, readConfig } from "@api/config";
import { Public } from "@api/public-route.decorator";
import { BetterAuthService } from "@authentication/integrations/better-auth/better-auth.service";
import { DATABASE_READY } from "@database/database-readiness.port";
import { DatabaseModule } from "@database/database.module";
import { IDENTITY_DATABASE } from "@database/public";
import { Controller, Get, Global, Module, UseGuards } from "@nestjs/common";
import type { Type } from "@nestjs/common";
import { GUARDS_METADATA, METHOD_METADATA } from "@nestjs/common/constants";
import {
  DiscoveryModule,
  DiscoveryService,
  MetadataScanner,
  Reflector,
} from "@nestjs/core";
import { getDrizzleToken } from "@nestjs/drizzle";
import { Test } from "@nestjs/testing";
import { ApiMetrics } from "@observability/api-metrics";

type ControllerDefinition = Pick<
  ReturnType<DiscoveryService["getControllers"]>[number],
  "instance" | "metatype"
>;

const inspectAdmission = (controllers: ControllerDefinition[]) => {
  const reflector = new Reflector();
  const scanner = new MetadataScanner();
  const missing: string[] = [];
  let routes = 0;

  for (const { instance, metatype } of controllers) {
    assert.ok(metatype, "Discovered controllers must have a class token");

    const prototype = Object.getPrototypeOf(instance);

    for (const method of scanner.getAllMethodNames(prototype)) {
      const handler = instance[method];

      if (reflector.get<number>(METHOD_METADATA, handler) === undefined) {
        continue;
      }

      routes += 1;

      const anonymous = reflector.getAllAndOverride(Public, [
        handler,
        metatype,
      ]);

      const guards = reflector.getAllAndMerge<unknown[]>(GUARDS_METADATA, [
        metatype,
        handler,
      ]);

      if (!(anonymous || guards.includes(AccountAdmissionGuard))) {
        missing.push(`${metatype.name}.${method}`);
      }
    }
  }

  return { missing, routes };
};

@Global()
@Module({
  exports: [DATABASE_READY, getDrizzleToken(IDENTITY_DATABASE)],
  providers: [
    { provide: DATABASE_READY, useValue: () => Promise.resolve() },
    { provide: getDrizzleToken(IDENTITY_DATABASE), useValue: {} },
  ],
})
// oxlint-disable-next-line typescript/no-extraneous-class -- Nest's test module is described entirely by decorator metadata.
class SyntheticDatabaseModule {}

test("every registered HTTP controller handler declares account admission or anonymous access", async () => {
  const config = readConfig({
    API_URL: "http://127.0.0.1:4345",
    AUTH_SECRET: "synthetic-admission-secret-".repeat(2),
    DATABASE_URL: "postgresql://synthetic:synthetic@127.0.0.1:1/admission",
    EMAIL_DELIVERY_TOKEN: "synthetic-delivery-token-".repeat(2),
    EMAIL_DELIVERY_URL: "http://127.0.0.1:1/messages",
    NODE_ENV: "test",
  });

  // Compile the real module/controller graph while substituting external
  // runtimes. No init/listen call means no lifecycle hooks or sockets run.
  const application = await Test.createTestingModule({
    imports: [AppModule, DiscoveryModule],
  })
    .overrideModule(DatabaseModule)
    .useModule(SyntheticDatabaseModule)
    .overrideProvider(ApiConfig)
    .useValue(config)
    .overrideProvider(BetterAuthService)
    .useValue({})
    .overrideProvider(ApiMetrics)
    .useValue({})
    .compile();

  try {
    const controllers = application.get(DiscoveryService).getControllers();
    const policy = inspectAdmission(controllers);

    assert.ok(controllers.length > 0, "Controller discovery cannot be empty");
    assert.ok(policy.routes > 0, "HTTP route discovery cannot be empty");
    assert.deepEqual(
      policy.missing,
      [],
      "HTTP handlers must declare @Public() or @UseGuards(AccountAdmissionGuard)"
    );
  } finally {
    await application.close();
  }
});

class RouteFixture {
  readonly value = "synthetic";

  @Get("inherited")
  inherited() {
    return this.value;
  }
}

@Controller("guarded")
@UseGuards(AccountAdmissionGuard)
class GuardedFixture extends RouteFixture {}

@Controller("anonymous")
@Public()
class AnonymousFixture extends RouteFixture {}

@Controller("per-method")
class MethodFixture {
  readonly value = "synthetic";

  @Get("guarded")
  @UseGuards(AccountAdmissionGuard)
  guarded() {
    return this.value;
  }

  @Get("anonymous")
  @Public()
  anonymous() {
    return this.value;
  }
}

class UnrelatedGuard {
  readonly allows = true;

  canActivate() {
    return this.allows;
  }
}

@Controller("unguarded")
class UnguardedFixture extends RouteFixture {}

@Controller("unrelated-guard")
@UseGuards(UnrelatedGuard)
class UnrelatedGuardFixture extends RouteFixture {}

const definitions = (controllers: Type<RouteFixture | MethodFixture>[]) =>
  controllers.map((metatype) => ({ instance: new metatype(), metatype }));

test("public metadata exposes typed boolean markers on controllers and handlers", () => {
  const reflector = new Reflector();

  const controller: boolean | undefined = reflector.get(
    Public,
    AnonymousFixture
  );

  const handler: boolean | undefined = reflector.get(
    Public,
    MethodFixture.prototype.anonymous
  );

  assert.equal(controller, true);
  assert.equal(handler, true);
  assert.equal(reflector.get(Public, GuardedFixture), undefined);
});

test("admission metadata includes controller, handler and inherited route policies", () => {
  assert.deepEqual(
    inspectAdmission(
      definitions([GuardedFixture, AnonymousFixture, MethodFixture])
    ),
    { missing: [], routes: 4 }
  );
});

test("a new unguarded route or unrelated guard fails the admission policy", () => {
  assert.deepEqual(
    inspectAdmission(definitions([UnguardedFixture, UnrelatedGuardFixture])),
    {
      missing: [
        "UnguardedFixture.inherited",
        "UnrelatedGuardFixture.inherited",
      ],
      routes: 2,
    }
  );
});
