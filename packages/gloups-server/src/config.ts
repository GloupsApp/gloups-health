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

const authConfig = Config.all({
  jwtSecret: Config.schema(Schema.RedactedFromValue(Schema.NonEmptyString), 'JWT_SECRET'),
  accessTokenTtlSeconds: positiveInt('JWT_ACCESS_TTL_SECONDS', 900),
  refreshTtlDays: Config.schema(Schema.Finite.check(Schema.isGreaterThan(0)), 'REFRESH_TTL_DAYS').pipe(
    Config.withDefault(60),
  ),
});

const quotaConfig = Config.all({
  freeAnalysesPerDay: nonNegativeInt('MIOUM_FREE_ANALYSES_PER_DAY', 3),
  dailyAnalysesMax: nonNegativeInt('MIOUM_DAILY_ANALYSES_MAX', 0),
  freeCoachPerWeek: nonNegativeInt('MIOUM_FREE_COACH_PER_WEEK', 10),
});

export const agentConfig = Config.all({
  concurrency: positiveInt('MIOUM_AI_CONCURRENCY', 4),
  model: Config.String('MIOUM_AI_MODEL').pipe(Config.withDefault('claude-opus-5-5')),
  oauthToken: optionalSecret('CLAUDE_CODE_OAUTH_TOKEN'),
  accessToken: optionalSecret('ANTHROPIC_ACCESS_TOKEN'),
  fallbackToken: optionalSecret('CLAUDE_CODE_OAUTH_TOKEN_FALLBACK'),
});

export const openCodeConfig = Config.all({
  apiKey: optionalSecret('OPENCODE_API_KEY'),
  apiUrl: Config.String('OPENCODE_API_URL').pipe(
    Config.withDefault('https://opencode.ai/inference/go/openai/v1'),
  ),
  model: Config.String('OPENCODE_MODEL').pipe(Config.withDefault('deepseek-v4.1-flash')),
});

const billingConfig = Config.all({
  environment: Config.String('NODE_ENV').pipe(Config.withDefault('development')),
  webhookSecret: optionalSecret('REVENUECAT_WEBHOOK_SECRET'),
});

const catalogUserAgent = Config.String('MIOUM_OFF_USER_AGENT');
const catalogConfig = Config.all({
  directory: Config.String('MIOUM_CATALOG_DIR').pipe(Config.withDefault('.catalog')),
  lookupUserAgent: catalogUserAgent.pipe(Config.withDefault('Gloups/0.1 (contact@gloups.app)')),
  imageUserAgent: catalogUserAgent.pipe(Config.withDefault('Gloups/0.1')),
});

export const appConfig = Config.all({
  databaseUrl,
  port: Config.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 65_535 })), 'PORT').pipe(
    Config.withDefault(3000),
  ),
  photoDirectory: Config.String('MIOUM_PHOTO_DIR').pipe(Config.withDefault('.photos')),
  agent: agentConfig,
  auth: authConfig,
  billing: billingConfig,
  catalog: catalogConfig,
  quota: quotaConfig,
});

export type AgentConfig = Config.Success<typeof agentConfig>;
export type OpenCodeConfig = Config.Success<typeof openCodeConfig>;
export type AuthConfig = Config.Success<typeof authConfig>;
export type BillingConfig = Config.Success<typeof billingConfig>;
export type CatalogConfig = Config.Success<typeof catalogConfig>;
export type QuotaConfig = Config.Success<typeof quotaConfig>;
