import { promisify } from "node:util";

const exit = () => process.exit(1);

/** Configuration and tracing can fail before Nest provides operational telemetry. */
export const exitStartupFailure = async (): Promise<never> => {
  const record = {
    component: "startup",
    environment: "unknown",
    error_kind: "initialization",
    event: "API_STARTUP_FAILED",
    level: "error",
    observability: true,
    release: "unknown",
    service: "gloups-api",
    timestamp: new Date().toISOString(),
  };

  // Flush this bounded record before exiting, even when stderr is a pipe.
  // An unavailable or stalled diagnostic stream must not keep startup alive.
  setTimeout(exit, 1000);
  process.stderr.once("error", exit);

  try {
    await promisify(process.stderr.write.bind(process.stderr))(
      `${JSON.stringify(record)}\n`
    );
  } catch {
    exit();
  }

  return exit();
};
