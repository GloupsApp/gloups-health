import { z } from "zod";

const optionalSetting = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().min(1).optional()
);

const environmentSchema = z.object({
  API_HOST: z.string().default("127.0.0.1"),
  API_URL: z.url(),
  APPLE_CLIENT_ID: z.string().min(1).optional(),
  APPLE_CLIENT_SECRET: z.string().min(1).optional(),
  AUTH_SECRET: z.string().min(32),
  DATABASE_URL: z.url().refine((value) => /^postgres(?:ql)?:/u.test(value)),
  EMAIL_DELIVERY_PROVIDER: z.enum(["http", "resend"]).default("http"),
  EMAIL_DELIVERY_TOKEN: z.string().min(32),
  EMAIL_DELIVERY_URL: z.url(),
  EMAIL_FROM: z.email().optional(),
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  LOCAL_APPLE_HEALTH_IMPORTS: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  LOCAL_SYNTHETIC_COMPANION: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  LOG_LEVEL: z
    .enum(["log", "warn", "error", "fatal", "debug", "verbose"])
    .default("log"),
  LOG_SLOW_REQUEST_MS: z.coerce.number().positive().default(1000),
  LOG_SUCCESS_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(1),
  METRICS_PORT: z.coerce.number().int().min(1).max(65_535).default(9464),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: z.url().optional(),
  OTEL_TRACES_SAMPLER_ARG: z.coerce.number().min(0).max(1).default(1),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4345),
  POSTHOG_HOST: optionalSetting,
  POSTHOG_PROJECT_TOKEN: optionalSetting,
  RELEASE_REVISION: z
    .string()
    .regex(/^(?:[a-f\d]{40}|unknown)$/u)
    .default("unknown"),
  SYNTHETIC_INFERENCE_ACCOUNT_LIMIT: z.coerce
    .number()
    .int()
    .min(0)
    .max(1000)
    .default(4),
  SYNTHETIC_INFERENCE_GLOBAL_UNITS: z.coerce
    .number()
    .int()
    .min(0)
    .max(1_000_000)
    .default(30),
  TRUST_CLOUDFLARE_PROXY: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

const validateCollectorEndpoint = (endpoint: string) => {
  const collector = new URL(endpoint);

  if (
    !["http:", "https:"].includes(collector.protocol) ||
    collector.username ||
    collector.password ||
    collector.search ||
    collector.hash
  ) {
    throw new Error(
      "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT must be an HTTP(S) endpoint without credentials or query parameters"
    );
  }
};

const validatePostHog = (
  config: Pick<ApiConfig, "POSTHOG_HOST" | "POSTHOG_PROJECT_TOKEN" | "NODE_ENV">
) => {
  if (Boolean(config.POSTHOG_HOST) !== Boolean(config.POSTHOG_PROJECT_TOKEN)) {
    throw new Error(
      "PostHog requires both POSTHOG_HOST and POSTHOG_PROJECT_TOKEN"
    );
  }

  if (config.POSTHOG_HOST) {
    const host = new URL(config.POSTHOG_HOST);
    const local = ["localhost", "127.0.0.1", "[::1]"].includes(host.hostname);

    if (
      (host.protocol !== "https:" &&
        !(
          config.NODE_ENV !== "production" &&
          local &&
          host.protocol === "http:"
        )) ||
      host.username ||
      host.password ||
      host.search ||
      host.hash ||
      host.pathname !== "/"
    ) {
      throw new Error(
        "POSTHOG_HOST must be an HTTPS origin (loopback HTTP is allowed outside production)"
      );
    }
  }
};

export const readConfig = (environment: NodeJS.ProcessEnv): ApiConfig => {
  const result = environmentSchema.safeParse(environment);

  if (!result.success) {
    throw new Error(
      `Invalid configuration: ${result.error.issues.map((issue) => issue.path.join(".")).join(", ")}`
    );
  }

  const config = result.data;
  validatePostHog(config);

  if (config.METRICS_PORT === config.PORT) {
    throw new Error("METRICS_PORT must differ from PORT");
  }

  const api = new URL(config.API_URL);
  const delivery = new URL(config.EMAIL_DELIVERY_URL);

  if (config.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT) {
    validateCollectorEndpoint(config.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT);
  }

  for (const [client, secret] of [
    [config.APPLE_CLIENT_ID, config.APPLE_CLIENT_SECRET],
    [config.GOOGLE_CLIENT_ID, config.GOOGLE_CLIENT_SECRET],
  ]) {
    if (Boolean(client) !== Boolean(secret)) {
      throw new Error(
        "Provider configuration requires both client ID and secret"
      );
    }
  }

  if (config.EMAIL_DELIVERY_PROVIDER === "resend" && !config.EMAIL_FROM) {
    throw new Error("EMAIL_FROM is required for Resend");
  }

  if (
    api.pathname !== "/" ||
    api.search ||
    api.hash ||
    api.username ||
    api.password
  ) {
    throw new Error("API_URL must be an origin");
  }

  if (
    config.NODE_ENV === "production" &&
    (api.protocol !== "https:" || delivery.protocol !== "https:")
  ) {
    throw new Error("Production API and email delivery require HTTPS");
  }

  return config;
};

export type ApiConfig = Readonly<z.output<typeof environmentSchema>>;
