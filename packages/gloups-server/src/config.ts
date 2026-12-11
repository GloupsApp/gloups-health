import { Array as Arr, Config, Option, pipe, Redacted, Schema, String as Str } from 'effect';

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

/** Better Auth signs session tokens with it, and refuses a secret under 32 characters. */
const AUTH_SECRET_MIN_LENGTH = 32;

/** A comma-separated list, empty when unset. */
function list(key: string) {
  return Config.Array(Schema.String, key).pipe(
    Config.withDefault([]),
    Config.map((values) => pipe(values, Arr.map((value) => Str.trim(value)), Arr.filter(Str.isNonEmpty))),
  );
}

export interface AuthConfigDefaults {
  readonly baseUrl?: URL;
  readonly webUrl?: Option.Option<URL>;
}

export function authConfig(defaults: AuthConfigDefaults = {}) {
  const baseUrl =
    defaults.baseUrl === undefined
      ? Config.URL('BETTER_AUTH_URL')
      : Config.URL('BETTER_AUTH_URL').pipe(Config.withDefault(defaults.baseUrl));
  const webUrl =
    defaults.webUrl === undefined
      ? Config.option(Config.URL('GLOUPS_WEB_URL'))
      : Config.option(Config.URL('GLOUPS_WEB_URL')).pipe(
          Config.map((configured) => (Option.isSome(configured) ? configured : (defaults.webUrl ?? Option.none()))),
        );

  return Config.all({
    secret: Config.schema(
      Schema.RedactedFromValue(Schema.String.check(Schema.isMinLength(AUTH_SECRET_MIN_LENGTH))),
      'BETTER_AUTH_SECRET',
    ),
    /** Where the API is reached from outside, such as https://api.gloups.app. */
    baseUrl,
    sessionTtlDays: positiveInt('SESSION_TTL_DAYS', 60),
    /** Every Google client the app signs in with: iOS, Android and web. Empty turns Google off. */
    googleClientIds: list('GOOGLE_CLIENT_IDS'),
    /** Who Apple's tokens may be issued to: the app's bundle id, then any Services ID. Empty turns Apple off. */
    appleAudiences: list('APPLE_AUDIENCES'),
    /** Google's secret for the web client, the first of GOOGLE_CLIENT_IDS. Empty keeps Google to the phone. */
    googleClientSecret: optionalSecret('GOOGLE_CLIENT_SECRET'),
    /**
     * Sign in with Apple on the web: the Services ID, and the key the API signs
     * its client secret with. Empty keeps Apple to the phone.
     */
    appleWeb: Config.all({
      serviceId: Config.String('APPLE_WEB_SERVICE_ID').pipe(Config.withDefault('')),
      teamId: Config.String('APPLE_TEAM_ID').pipe(Config.withDefault('')),
      keyId: Config.String('APPLE_KEY_ID').pipe(Config.withDefault('')),
      privateKey: optionalSecret('APPLE_PRIVATE_KEY'),
    }),
    /**
     * Where people sign in on the web and let an agent in, such as
     * https://my.gloups.app. Unset, no agent can connect.
     */
    webUrl,
  });
}

export const quotaConfig = Config.all({
  freeAnalysesPerDay: nonNegativeInt('GLOUPS_FREE_ANALYSES_PER_DAY', 3),
  dailyAnalysesMax: nonNegativeInt('GLOUPS_DAILY_ANALYSES_MAX', 0),
  freeCoachPerWeek: nonNegativeInt('GLOUPS_FREE_COACH_PER_WEEK', 10),
});

export const modelConfig = Config.all({
  apiKey: optionalSecret('ANTHROPIC_API_KEY'),
  apiUrl: Config.String('ANTHROPIC_API_URL').pipe(Config.withDefault('https://api.anthropic.com')),
  model: Config.String('ANTHROPIC_MODEL').pipe(Config.withDefault('claude-haiku-5-5')),
  /** The model that reads a photo. */
  photoModel: Config.String('ANTHROPIC_PHOTO_MODEL').pipe(Config.withDefault('claude-sonnet-5-5')),
  concurrency: positiveInt('ANTHROPIC_CONCURRENCY', 4),
});

export const billingConfig = Config.all({
  environment: Config.String('NODE_ENV').pipe(Config.withDefault('development')),
  webhookSecret: optionalSecret('REVENUECAT_WEBHOOK_SECRET'),
});

const catalogUserAgent = Config.String('GLOUPS_OFF_USER_AGENT');
export const catalogConfig = Config.all({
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
  release: Config.String('RELEASE_REVISION').pipe(Config.withDefault('development')),
  environment: Config.String('NODE_ENV').pipe(Config.withDefault('development')),
});

const defaultAuthConfig = authConfig();

export const appConfig = Config.all({
  databaseUrl,
  port: Config.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 65_535 })), 'PORT').pipe(
    Config.withDefault(3000),
  ),
  photoDirectory: Config.String('GLOUPS_PHOTO_DIR').pipe(Config.withDefault('.photos')),
  agent: modelConfig,
  auth: defaultAuthConfig,
  billing: billingConfig,
  catalog: catalogConfig,
  quota: quotaConfig,
  telemetry: telemetryConfig,
});

export type ModelConfig = Config.Success<typeof modelConfig>;
export type AuthConfig = Config.Success<typeof defaultAuthConfig>;
export type BillingConfig = Config.Success<typeof billingConfig>;
export type TelemetryConfig = Config.Success<typeof telemetryConfig>;
export type CatalogConfig = Config.Success<typeof catalogConfig>;
export type QuotaConfig = Config.Success<typeof quotaConfig>;
