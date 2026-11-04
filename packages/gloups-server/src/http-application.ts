import { API_CONFIG } from "@api/api-config.module";
import type { ApiConfig } from "@api/config";
import type { NestApplicationOptions } from "@nestjs/common";
import { NodeAdapter } from "@nestjs/platform-node";
import type { NestNodeApplication } from "@nestjs/platform-node";
import { OperationalTelemetry } from "@observability/public";

export const httpApplicationOptions = {
  bodyParser: false,
  logger: false,
  routeConflictPolicy: { duplicate: "error" },
} satisfies NestApplicationOptions;

export const configureHttpApplication = (app: NestNodeApplication) => {
  const config = app.get<ApiConfig>(API_CONFIG);
  const production = config.NODE_ENV === "production";

  app.useSecurityHeaders({
    contentSecurityPolicy: {
      directives: { upgradeInsecureRequests: production ? [] : null },
    },
    strictTransportSecurity: production,
  });
  const adapter = app.getHttpAdapter();

  if (!(adapter instanceof NodeAdapter)) {
    throw new TypeError("HTTP observability requires the native Node adapter");
  }

  const telemetry = app.get(OperationalTelemetry);
  adapter.setOnRequestHook((request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    telemetry.observe(request, response, next);
  });
  app.enableCors({ credentials: true, origin: config.API_URL });
};
