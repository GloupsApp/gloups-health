import "reflect-metadata";
import { AppModule } from "@api/app.module";
import { ApiConfig } from "@api/config";
import {
  configureHttpApplication,
  httpApplicationOptions,
} from "@api/http-application";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter } from "@nestjs/platform-node";
import type { NestNodeApplication } from "@nestjs/platform-node";
import { OperationalTelemetry } from "@observability/public";

let app: NestNodeApplication | undefined;

try {
  app = await NestFactory.create<NestNodeApplication>(
    AppModule,
    new NodeAdapter(),
    {
      ...httpApplicationOptions,
      abortOnError: false,
    }
  );

  const config = app.get(ApiConfig);
  const telemetry = app.get(OperationalTelemetry);

  configureHttpApplication(app);
  app.enableShutdownHooks();

  await app.listen(config.PORT, config.API_HOST);
  telemetry.started();
} catch (error) {
  if (app) {
    app
      .get(OperationalTelemetry)
      .failure("startup", error instanceof Error ? error : undefined);
  } else {
    process.stderr.write(
      `${JSON.stringify({ component: "startup", environment: "unknown", error_kind: "initialization", event: "API_STARTUP_FAILED", level: "error", observability: true, release: "unknown", service: "gloups-api", timestamp: new Date().toISOString() })}\n`
    );
  }

  await app?.close();
  process.exitCode = 1;
}
