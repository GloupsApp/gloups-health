import "reflect-metadata";
import { AppModule } from "@api/app.module";
import { ApiConfig } from "@api/config";
import { HttpErrors } from "@api/http-errors.filter";
import { NestFactory } from "@nestjs/core";
import { NodeAdapter } from "@nestjs/platform-node";
import type {
  NestNodeApplication,
  NodeRequest,
  NodeResponse,
} from "@nestjs/platform-node";
import { HTTP_METRICS, OperationalTelemetry } from "@observability/public";
import type { ObserveHttpRequest } from "@observability/public";

let app: NestNodeApplication | undefined;

try {
  app = await NestFactory.create<NestNodeApplication>(
    AppModule,
    new NodeAdapter(),
    { abortOnError: false, bodyParser: false, logger: false }
  );

  const config = app.get(ApiConfig);
  const telemetry = app.get(OperationalTelemetry);

  app.use(app.get<ObserveHttpRequest>(HTTP_METRICS));
  app.enableCors({ credentials: true, origin: config.API_URL });
  app.use((_request: NodeRequest, response: NodeResponse, next: () => void) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    next();
  });
  app.useGlobalFilters(new HttpErrors(telemetry));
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
