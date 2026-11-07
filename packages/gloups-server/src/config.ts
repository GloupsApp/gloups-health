import { Config, Redacted, Schema } from 'effect';

function nonNegativeInt(key: string, fallback: number) {
  return Config.schema(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)), key).pipe(
    Config.withDefault(fallback),
  );
}

function positiveInt(key: string, fallback: number) {
  return Config.schema(Schema.Int.check(Schema.isGreaterThan(0)), key).pipe(Config.withDefault(fallback));
}

function optionalSecret(key: string) {
  return Config.Redacted(key).pipe(Config.withDefault(Redacted.make('')));
}

export const databaseUrl = Config.schema(Schema.RedactedFromValue(Schema.NonEmptyString), 'DATABASE_URL');

/** HS256 takes a key at least as long as its 32-byte hash. */
const JWT_SECRET_MIN_LENGTH = 32;

const authConfig = Config.all({
  jwtSecret: Config.schema(
    Schema.RedactedFromValue(Schema.String.check(Schema.isMinLength(JWT_SECRET_MIN_LENGTH))),
    'JWT_SECRET',
  ),
  accessTokenTtlSeconds: positiveInt('JWT_ACCESS_TTL_SECONDS', 900),
  refreshTtlDays: Config.schema(Schema.Finite.check(Schema.isGreaterThan(0)), 'REFRESH_TTL_DAYS').pipe(
    Config.withDefault(60),
  ),
});

const quotaConfig = Config.all({
  freeAnalysesPerDay: nonNegativeInt('GLOUPS_FREE_ANALYSES_PER_DAY', 3),
  dailyAnalysesMax: nonNegativeInt('GLOUPS_DAILY_ANALYSES_MAX', 0),
  freeCoachPerWeek: nonNegativeInt('GLOUPS_FREE_COACH_PER_WEEK', 10),
});

export const openCodeConfig = Config.all({
  apiKey: optionalSecret('OPENCODE_API_KEY'),
  apiUrl: Config.String('OPENCODE_API_URL').pipe(
    Config.withDefault('https://opencode.ai/inference/go/openai/v1'),
  ),
  model: Config.String('OPENCODE_MODEL').pipe(Config.withDefault('deepseek-v4.1-flash')),
  concurrency: positiveInt('OPENCODE_CONCURRENCY', 4),
});

const billingConfig = Config.all({
  environment: Config.String('NODE_ENV').pipe(Config.withDefault('development')),
  webhookSecret: optionalSecret('REVENUECAT_WEBHOOK_SECRET'),
});

const catalogUserAgent = Config.String('GLOUPS_OFF_USER_AGENT');
const catalogConfig = Config.all({
  directory: Config.String('GLOUPS_CATALOG_DIR').pipe(Config.withDefault('.catalog')),
  lookupUserAgent: catalogUserAgent.pipe(Config.withDefault('Gloups/0.1 (hello@gloups.app)')),
  imageUserAgent: catalogUserAgent.pipe(Config.withDefault('Gloups/0.1')),
});

const telemetryConfig = Config.all({
  tracesUrl: Config.String('OTEL_EXPORTER_OTLP_TRACES_ENDPOINT').pipe(Config.withDefault('')),
  sampleRatio: Config.schema(
    Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 1 })),
    'OTEL_TRACES_SAMPLER_ARG',
  ).pipe(Config.withDefault(1)),
  metricsHost: Config.String('METRICS_HOST').pipe(Config.withDefault('127.0.0.1')),
  metricsPort: nonNegativeInt('METRICS_PORT', 0),
  release: Config.String('RELEASE_REVISION').pipe(Config.withDefault('development')),
  clickhouse: Config.all({
    url: Config.String('CLICKHOUSE_URL').pipe(Config.withDefault('')),
    user: Config.String('CLICKHOUSE_USER').pipe(Config.withDefault('gloups_api')),
    password: optionalSecret('CLICKHOUSE_PASSWORD'),
  }),
  environment: Config.String('NODE_ENV').pipe(Config.withDefault('development')),
});

export const appConfig = Config.all({
  databaseUrl,
  port: Config.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 65_535 })), 'PORT').pipe(
    Config.withDefault(3000),
  ),
  photoDirectory: Config.String('GLOUPS_PHOTO_DIR').pipe(Config.withDefault('.photos')),
  agent: openCodeConfig,
  auth: authConfig,
  billing: billingConfig,
  catalog: catalogConfig,
  quota: quotaConfig,
  telemetry: telemetryConfig,
});

export type OpenCodeConfig = Config.Success<typeof openCodeConfig>;
export type AuthConfig = Config.Success<typeof authConfig>;
export type BillingConfig = Config.Success<typeof billingConfig>;
export type TelemetryConfig = Config.Success<typeof telemetryConfig>;
export type CatalogConfig = Config.Success<typeof catalogConfig>;
export type QuotaConfig = Config.Success<typeof quotaConfig>;
