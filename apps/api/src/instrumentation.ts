// Preload with node --import before loading any application or PostgreSQL module.
import { readConfig } from "@api/config";
import { exitStartupFailure } from "@api/startup-failure";
import { startTracing } from "@observability/tracing";

try {
  startTracing(readConfig(process.env));
} catch {
  await exitStartupFailure();
}
