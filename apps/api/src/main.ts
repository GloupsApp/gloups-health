import "reflect-metadata";
import { AppModule } from "@api/app.module";
import { ApiConfig, readConfig } from "@api/config";
import {
  configureHttpApplication,
  httpApplicationOptions,
} from "@api/http-application";
import { exitStartupFailure } from "@api/startup-failure";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter } from "@nestjs/platform-node";
import type { NestNodeApplication } from "@nestjs/platform-node";
import { ApiLogger, OperationalTelemetry } from "@observability/public";

let app: NestNodeApplication | undefined;

try {
  app = await NestFactory.create<NestNodeApplication>(
    AppModule,
    new NodeAdapter(),
    {
      ...httpApplicationOptions,
      abortOnError: false,
      logger: new ApiLogger(readConfig(process.env)),
    }
  );

  const config = app.get(ApiConfig);
  const telemetry = app.get(OperationalTelemetry);
  app.useLogger(app.get(ApiLogger));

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
    await exitStartupFailure();
  }

  await app?.close();
  process.exitCode = 1;
}
