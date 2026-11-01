import { z } from "zod";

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
  METRICS_PORT: z.coerce.number().int().min(1).max(65_535).default(9464),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4345),
  TRUST_CLOUDFLARE_PROXY: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
});

export const readConfig = (environment: NodeJS.ProcessEnv): ApiConfig => {
  const result = environmentSchema.safeParse(environment);

  if (!result.success) {
    throw new Error(
      `Invalid configuration: ${result.error.issues.map((issue) => issue.path.join(".")).join(", ")}`
    );
  }

  const config = result.data;

  if (config.METRICS_PORT === config.PORT) {
    throw new Error("METRICS_PORT must differ from PORT");
  }

  const api = new URL(config.API_URL);
  const delivery = new URL(config.EMAIL_DELIVERY_URL);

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

/** Validated configuration contract and runtime injection token. */
export abstract class ApiConfig implements z.infer<typeof environmentSchema> {
  abstract readonly API_HOST: string;
  abstract readonly API_URL: string;
  abstract readonly APPLE_CLIENT_ID?: string | undefined;
  abstract readonly APPLE_CLIENT_SECRET?: string | undefined;
  abstract readonly AUTH_SECRET: string;
  abstract readonly DATABASE_URL: string;
  abstract readonly EMAIL_DELIVERY_PROVIDER: "http" | "resend";
  abstract readonly EMAIL_DELIVERY_TOKEN: string;
  abstract readonly EMAIL_DELIVERY_URL: string;
  abstract readonly EMAIL_FROM?: string | undefined;
  abstract readonly GOOGLE_CLIENT_ID?: string | undefined;
  abstract readonly GOOGLE_CLIENT_SECRET?: string | undefined;
  abstract readonly METRICS_PORT: number;
  abstract readonly NODE_ENV: "development" | "test" | "production";
  abstract readonly PORT: number;
  abstract readonly TRUST_CLOUDFLARE_PROXY: boolean;
}
