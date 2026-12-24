import * as Cloudflare from '@alchemy.run/cloudflare';
import { aiProvider } from '@gloups/ai/provider';
import { RuntimeContext, Stage } from 'alchemy';
import {
  Array as Arr,
  Config,
  ConfigProvider,
  Context,
  Effect,
  Layer,
  Option,
  pipe,
  Record as Rec,
  type Redacted,
  Schema,
  String as Str,
} from 'effect';
import { importAppleKey } from './Identity/AppleSecret.ts';

/** Where production answers. Agents' tokens, and Google's and Apple's callbacks, are bound to the first. */
export const PROD_API_URL = 'https://api.gloups.app';
export const PROD_WEB_URL = 'https://my.gloups.app';
const DEV_API_URL = 'http://127.0.0.1:3000';
const DEV_WEB_URL = 'http://127.0.0.1:3001';

/** Better Auth refuses to sign sessions with less. */
const AUTH_SECRET_MIN_LENGTH = 32;

const text = (name: string) => Config.option(Config.NonEmptyString(name));
const secret = (name: string) => Config.option(Config.Redacted(name));
const url = (name: string) => Config.option(Config.URL(name));

/** A comma-separated list. An empty one counts as unset. */
const list = (name: string) =>
  Config.Array(Schema.String, name).pipe(
    Config.map((values) => pipe(values, Arr.map(Str.trim), Arr.filter(Str.isNonEmpty))),
    Config.option,
    Config.map(Option.filter((values) => Arr.isReadonlyArrayNonEmpty(values))),
  );

/**
 * Who answers production's addresses while its data moves: the old Workers
 * (`off`), nobody but the import (`importing`), or this one (`open`). A new
 * production stays closed until told: a sign-up there before the import would
 * take an address the import needs.
 */
export const cutover = (stage: string) =>
  Config.Literals(['off', 'importing', 'open'], 'GLOUPS_CUTOVER').pipe(
    Config.withDefault(stage === 'prod' ? ('off' as const) : ('open' as const)),
  );

const authSecret = Config.schema(
  Schema.RedactedFromValue(Schema.String.check(Schema.isMinLength(AUTH_SECRET_MIN_LENGTH))),
  'BETTER_AUTH_SECRET',
).pipe(Config.option);

/** Production needs all of these. Elsewhere, a missing one turns its feature off. */
const features = Config.all({
  /** Every Google client the app signs in with: the web's first, then iOS and Android. */
  GOOGLE_CLIENT_IDS: list('GOOGLE_CLIENT_IDS'),
  /** Of the web's client. */
  GOOGLE_CLIENT_SECRET: secret('GOOGLE_CLIENT_SECRET'),
  /** Who Apple's tokens may be issued to: the app's bundle id first, then any Services ID. */
  APPLE_AUDIENCES: list('APPLE_AUDIENCES'),
  /** The web's Services ID, and the key its client secret is signed with. */
  APPLE_WEB_SERVICE_ID: text('APPLE_WEB_SERVICE_ID'),
  APPLE_TEAM_ID: text('APPLE_TEAM_ID'),
  APPLE_KEY_ID: text('APPLE_KEY_ID'),
  APPLE_PRIVATE_KEY: secret('APPLE_PRIVATE_KEY'),
  REVENUECAT_WEBHOOK_SECRET: secret('REVENUECAT_WEBHOOK_SECRET'),
});

/** Where the store tells until when someone paid. Production's own: a preview must not hold its key. */
const storeReader = Config.all({
  REVENUECAT_API_KEY: secret('REVENUECAT_API_KEY'),
  REVENUECAT_PROJECT_ID: text('REVENUECAT_PROJECT_ID'),
});

/** Outside production, a test or a local run may move the API and the web, and collect its telemetry. */
const addresses = Config.all({
  api: url('BETTER_AUTH_URL'),
  web: url('GLOUPS_WEB_URL'),
  telemetry: url('GLOUPS_TELEMETRY_URL'),
});

/** Stops the deploy before it creates anything. */
const refusal = (message: string) => new Config.ConfigError(new ConfigProvider.SourceError({ message }));

/** Every setting of a stage. `ownUrl` is where its Worker is deployed, once it is. */
export const readSettings = Effect.fn('readSettings')(function* (stage: string, ownUrl: string | undefined) {
  const prod = stage === 'prod';
  const local = Str.startsWith(stage, 'dev');
  const moving = yield* cutover(stage);
  const signing = yield* authSecret;
  const found = yield* features;
  // Read only while importing, so the Worker holds no import secret at any other time.
  const importing = moving === 'importing';
  const importSecret = importing ? yield* secret('GLOUPS_IMPORT_SECRET') : Option.none<Redacted.Redacted>();
  const reader = prod ? yield* storeReader : { REVENUECAT_API_KEY: Option.none(), REVENUECAT_PROJECT_ID: Option.none() };
  // `@gloups/ai` reads this key itself: here only so that a deploy without it
  // stops. What is read is given to the Worker, and Gemma needs none.
  const claude = prod && (yield* aiProvider) === 'anthropic';
  const claudeKey = claude ? yield* secret('ANTHROPIC_API_KEY') : Option.none<Redacted.Redacted>();
  const ownerSecret = yield* secret('GLOUPS_OWNER_SECRET');

  const needed: Record<string, Option.Option<unknown>> = {
    BETTER_AUTH_SECRET: signing,
    ...(prod ? { ...found, ...reader } : {}),
    ...(claude ? { ANTHROPIC_API_KEY: claudeKey } : {}),
    ...(importing ? { GLOUPS_IMPORT_SECRET: importSecret } : {}),
  };
  // An unset GitHub secret arrives as empty text, which counts as unset.
  const missing = pipe(needed, Rec.filter(Option.isNone), Rec.keys);
  if (Option.isNone(signing) || missing.length > 0) return yield* Effect.fail(
      refusal(`Stage ${stage} needs these settings, which are unset or empty: ${Arr.join(missing, ', ')}`),
    );

  // A key pasted badly is found by the deploy, not by the first person who signs in with it.
  if (prod && globalThis.__ALCHEMY_RUNTIME__ !== true && Option.isSome(found.APPLE_PRIVATE_KEY)) {
    yield* importAppleKey(found.APPLE_PRIVATE_KEY.value).pipe(
      Effect.mapError(() => refusal(`Stage ${stage} cannot sign with APPLE_PRIVATE_KEY: it is no PKCS #8 key for ES256`)),
    );
  }

  const given = prod
    ? { api: Option.some(new URL(PROD_API_URL)), web: Option.some(new URL(PROD_WEB_URL)), telemetry: Option.none<URL>() }
    : yield* addresses;

  return {
    prod,
    cutover: moving,
    /** Where the API is reached from outside. */
    apiUrl: Option.getOrElse(given.api, () => new URL(local || ownUrl === undefined ? DEV_API_URL : ownUrl)),
    /** Where people sign in on the web and let agents in. None, no agent can connect. */
    webUrl: Option.orElse(given.web, () => (local ? Option.some(new URL(DEV_WEB_URL)) : Option.none())),
    authSecret: signing.value,
    google: Option.map(found.GOOGLE_CLIENT_IDS, (clientIds) => ({
      clientIds,
      /** None keeps Google to the phone. */
      webSecret: found.GOOGLE_CLIENT_SECRET,
    })),
    apple: Option.map(found.APPLE_AUDIENCES, (audiences) => ({
      audiences,
      /** None keeps Apple to the phone. */
      web: Option.all({
        serviceId: found.APPLE_WEB_SERVICE_ID,
        teamId: found.APPLE_TEAM_ID,
        keyId: found.APPLE_KEY_ID,
        privateKey: found.APPLE_PRIVATE_KEY,
      }),
    })),
    /** What the store sends with each event. None, every event is refused. */
    storeSecret: found.REVENUECAT_WEBHOOK_SECRET,
    /** None outside production. */
    storeApi: Option.all({ key: reader.REVENUECAT_API_KEY, project: reader.REVENUECAT_PROJECT_ID }),
    /** None unless the stage is importing. */
    importSecret,
    /** What `scripts/list-named-photos.ts` sends. Set for as long as it runs; none, nobody is let in. */
    ownerSecret,
    /** A collector for a test or a local run. Production's comes from the stack. */
    telemetryUrl: given.telemetry,
  };
});

/**
 * The API's settings, read while its Worker is declared: a value read then is
 * bound to the Worker, and one read later is not there.
 */
export class Settings extends Context.Service<Settings, Effect.Success<ReturnType<typeof readSettings>>>()(
  '@gloups/server/Settings',
) {}

export const SettingsLive = Layer.effect(
  Settings,
  Effect.gen(function* () {
    const stage = yield* Stage;
    // Unknown while planning: the Worker has no address yet.
    const ownUrl: string | undefined = yield* Effect.flatten(Cloudflare.Worker.URL);
    return yield* readSettings(stage, ownUrl);
  }),
).pipe(Layer.provide(RuntimeContext.phantom));
