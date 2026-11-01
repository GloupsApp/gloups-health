// Preload with node --import before loading any application or PostgreSQL module.
import { readConfig } from "@api/config";
import { startTracing } from "@observability/tracing";

startTracing(readConfig(process.env));
