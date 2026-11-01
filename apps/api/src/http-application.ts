import { ApiConfig } from "@api/config";
import type { NestApplicationOptions } from "@nestjs/common";
import type {
  NestNodeApplication,
  NodeRequest,
  NodeResponse,
} from "@nestjs/platform-node";

export const httpApplicationOptions = {
  bodyParser: false,
  logger: false,
  routeConflictPolicy: { duplicate: "error" },
} satisfies NestApplicationOptions;

export const configureHttpApplication = (app: NestNodeApplication) => {
  const config = app.get(ApiConfig);
  const production = config.NODE_ENV === "production";

  app.useSecurityHeaders({
    contentSecurityPolicy: {
      directives: { upgradeInsecureRequests: production ? [] : null },
    },
    strictTransportSecurity: production,
  });
  app.enableCors({ credentials: true, origin: config.API_URL });
  app.use((_request: NodeRequest, response: NodeResponse, next: () => void) => {
    response.setHeader("Cache-Control", "no-store");
    next();
  });
};
