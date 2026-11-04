import { promisify } from "node:util";

import { ApiLogger } from "@observability/api-logger";

const exit = () => process.exit(1);

/** Configuration and tracing can fail before Nest provides operational telemetry. */
export const exitStartupFailure = async (): Promise<never> => {
  const logger = new ApiLogger({
    LOG_LEVEL: "log",
    NODE_ENV: "unknown",
    RELEASE_REVISION: "unknown",
  });

  const record = {
    component: "startup",
    error_kind: "initialization",
  };

  // Flush this bounded record before exiting, even when stderr is a pipe.
  // An unavailable or stalled diagnostic stream must not keep startup alive.
  setTimeout(exit, 1000);
  process.stderr.once("error", exit);

  try {
    logger.error("API_STARTUP_FAILED", record);
    // An empty write waits behind the logger's record without emitting another line.
    await promisify(process.stderr.write.bind(process.stderr))("");
  } catch {
    exit();
  }

  return exit();
};
