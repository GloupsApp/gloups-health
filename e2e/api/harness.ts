import { execFile, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { createMailSink, serverPort } from "@tools/mail-sink";

const repositoryRoot = fileURLToPath(new URL("../../", import.meta.url));

export const execute = promisify(execFile);

export const POSTGRES_IMAGE =
  "postgres:18.6-bookworm@sha256:5c4783a8cc3f0074912164f94dfa1be4e043438f0f707cf968d7af9a0d31a2c8";

export const waitFor = async (
  condition: () => Promise<boolean> | boolean,
  timeout = 30_000
) => {
  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    try {
      if (await condition()) {
        return;
      }
    } catch {
      // The process or database may still be starting.
    }

    await delay(100);
  }

  throw new Error("Service did not become ready within the timeout");
};

const freePort = async () => {
  const server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");

  try {
    return serverPort(server);
  } finally {
    await promisify(server.close.bind(server))();
  }
};

interface HarnessOptions {
  providers?: boolean;
  schemas?: boolean;
  localAppleHealthImports?: boolean;
  localSyntheticCompanion?: boolean;
  inferenceFixture?: boolean;
  inferenceAccountLimit?: number;
  inferenceGlobalUnits?: number;
  apiPort?: number;
  mailPort?: number;
  trustCloudflareProxy?: boolean;
  traceEndpoint?: string;
  posthogHost?: string;
  posthogProjectToken?: string;
}

const apiFixture = ({
  providers,
  schemas,
  inferenceFixture,
}: HarnessOptions) => {
  const fixtures = [
    providers ? "provider-server" : null,
    schemas ? "schema-server" : null,
    inferenceFixture ? "inference-server" : null,
  ].filter((entry) => entry !== null);

  if (fixtures.length > 1) {
    throw new Error("Choose one compiled API fixture");
  }

  const [name] = fixtures;

  return name === undefined
    ? "apps/api/dist/main.js"
    : `apps/api/dist/tests/test/${name}.js`;
};

export const startHarness = async ({
  providers = false,
  schemas = false,
  localAppleHealthImports = false,
  localSyntheticCompanion,
  inferenceFixture,
  inferenceAccountLimit,
  inferenceGlobalUnits,
  apiPort = 0,
  mailPort = 0,
  trustCloudflareProxy = false,
  traceEndpoint = "",
  posthogHost = "",
  posthogProjectToken = "",
}: HarnessOptions = {}) => {
  const entryPoint = apiFixture({
    inferenceFixture: Boolean(inferenceFixture),
    providers,
    schemas,
  });

  const name = `gloups-glo5-integration-${randomUUID()}`;
  const password = randomBytes(24).toString("hex");
  const databasePort = await freePort();
  const token = randomBytes(32).toString("hex");
  const sink = await createMailSink(token, mailPort);
  let child: ReturnType<typeof spawn> | null = null;
  let diagnostics = "";

  const stopApi = async () => {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      child = null;

      return;
    }

    const processToStop = child;
    child = null;
    const exited = once(processToStop, "exit");
    const timeout = new AbortController();
    processToStop.kill("SIGTERM");
    let result;

    try {
      result = await Promise.race([
        exited,
        delay(5000, undefined, { signal: timeout.signal }).then(() => {
          processToStop.kill("SIGKILL");
          throw new Error("API failed to shut down cleanly");
        }),
      ]);
    } finally {
      timeout.abort();
    }

    if (result[0] !== 0 && result[1] !== "SIGTERM") {
      throw new Error("API exited unexpectedly");
    }
  };

  const close = async () => {
    try {
      await stopApi();
    } finally {
      await sink.close();
      await execute("docker", ["rm", "--force", "--volumes", name]);
    }
  };

  try {
    await execute("docker", [
      "run",
      "--detach",
      "--name",
      name,
      "--publish",
      `127.0.0.1:${databasePort}:5432`,
      "--env",
      `POSTGRES_PASSWORD=${password}`,
      "--env",
      "POSTGRES_USER=gloups",
      "--env",
      "POSTGRES_DB=gloups_glo5",
      POSTGRES_IMAGE,
    ]);

    const sql = async (query: string, database = "gloups_glo5") =>
      (
        await execute("docker", [
          "exec",
          name,
          "psql",
          "-U",
          "gloups",
          "-d",
          database,
          "--set",
          "ON_ERROR_STOP=1",
          "-Atc",
          query,
        ])
      ).stdout.trim();

    await waitFor(async () => (await sql("SELECT 1")) === "1");

    // PostgreSQL's image first accepts Unix sockets through a temporary server.
    // Wait for the final TCP listener used by migrations and the API as well.
    await waitFor(async () => {
      await execute("docker", [
        "exec",
        name,
        "pg_isready",
        "-h",
        "127.0.0.1",
        "-U",
        "gloups",
        "-d",
        "gloups_glo5",
      ]);

      return true;
    });

    const published = (
      await execute("docker", ["port", name, "5432/tcp"])
    ).stdout.trim();

    const dbPort = published.split(":").at(-1);
    const port = apiPort || (await freePort());
    const metricsPort = await freePort();
    const url = `http://127.0.0.1:${port}`;

    const environment: NodeJS.ProcessEnv = {
      ...process.env,
      API_HOST: "127.0.0.1",
      API_URL: url,
      AUTH_SECRET: randomBytes(32).toString("hex"),
      DATABASE_URL: `postgresql://gloups:${password}@127.0.0.1:${dbPort}/gloups_glo5`,
      EMAIL_DELIVERY_TOKEN: token,
      EMAIL_DELIVERY_URL: sink.url,
      LOCAL_APPLE_HEALTH_IMPORTS: String(localAppleHealthImports),
      LOCAL_SYNTHETIC_COMPANION: String(Boolean(localSyntheticCompanion)),
      METRICS_PORT: String(metricsPort),
      NODE_ENV: "test",
      OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: traceEndpoint || undefined,
      PORT: String(port),
      POSTHOG_HOST: posthogHost || undefined,
      POSTHOG_PROJECT_TOKEN: posthogProjectToken || undefined,
      SYNTHETIC_INFERENCE_ACCOUNT_LIMIT: inferenceAccountLimit?.toString(),
      SYNTHETIC_INFERENCE_GLOBAL_UNITS: inferenceGlobalUnits?.toString(),
      TRUST_CLOUDFLARE_PROXY: String(trustCloudflareProxy ?? false),
    };

    if (providers) {
      environment["APPLE_CLIENT_ID"] = "army-apple";
      environment["APPLE_CLIENT_SECRET"] = "synthetic-apple-secret";
      environment["GOOGLE_CLIENT_ID"] = "army-google";
      environment["GOOGLE_CLIENT_SECRET"] = "synthetic-google-secret";
    }

    await execute(process.execPath, ["apps/api/dist/migrate.js"], {
      cwd: repositoryRoot,
      env: environment,
    });

    const startApi = async () => {
      child = spawn(
        process.execPath,
        ["--import", "./apps/api/dist/instrumentation.js", entryPoint],
        { cwd: repositoryRoot, env: environment, stdio: "pipe" }
      );
      child.stdout?.on("data", (chunk: Buffer) => {
        diagnostics += chunk.toString();
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        diagnostics += chunk.toString();
      });
      await waitFor(async () => (await fetch(`${url}/healthz`)).ok);
    };

    await startApi();

    return {
      close,
      diagnostics: () => diagnostics,
      mailToken: token,
      metricsUrl: `http://127.0.0.1:${metricsPort}`,
      restartApi: async () => {
        await stopApi();
        await startApi();
      },
      restartDatabase: async () => {
        await execute("docker", ["restart", name]);
        await waitFor(async () => (await sql("SELECT 1")) === "1");
        await waitFor(async () => (await fetch(`${url}/healthz`)).ok);
      },
      setDatabaseAvailable: async (available: boolean) => {
        await execute("docker", [available ? "start" : "stop", name]);

        if (available) {
          await waitFor(async () => (await sql("SELECT 1")) === "1");
          await waitFor(async () => (await fetch(`${url}/healthz`)).ok);
        }
      },
      sink,
      sql,
      url,
    };
  } catch (error) {
    await close();
    throw error;
  }
};
