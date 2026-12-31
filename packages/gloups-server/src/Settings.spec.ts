import { describe, expect, it } from 'bun:test';
import { ConfigProvider, Effect, Option, Record as Rec, Redacted, String as Str } from 'effect';
import { cutover, readSettings } from './Settings.ts';

const AUTH_SECRET = 'synthetic-secret-synthetic-secret-0001';
const OWN_URL = 'https://gloups-pr-7.example.workers.dev';

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const APPLE_PRIVATE_KEY = Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64');

/** Everything production needs, none of it real. */
const complete = {
  APPLE_AUDIENCES: 'app.gloups.synthetic, app.gloups.synthetic.web',
  APPLE_KEY_ID: 'SYNTHKEY01',
  APPLE_PRIVATE_KEY,
  APPLE_TEAM_ID: 'SYNTHTEAM1',
  APPLE_WEB_SERVICE_ID: 'app.gloups.synthetic.web',
  BETTER_AUTH_SECRET: AUTH_SECRET,
  GOOGLE_CLIENT_IDS: 'web.synthetic, ios.synthetic',
  GOOGLE_CLIENT_SECRET: 'synthetic-google-secret',
  REVENUECAT_API_KEY: 'synthetic-store-key',
  REVENUECAT_PROJECT_ID: 'proj-synthetic',
  REVENUECAT_WEBHOOK_SECRET: 'synthetic-webhook-secret',
};

const names = Rec.keys(complete);

const provided = (env: Record<string, string>) =>
  Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env }));

const read = (stage: string, env: Record<string, string>, ownUrl?: string) =>
  readSettings(stage, ownUrl).pipe(provided(env));

const refused = (stage: string, env: Record<string, string>) =>
  readSettings(stage, undefined).pipe(provided(env), Effect.flip, Effect.map(String));

function check<E>(name: string, test: Effect.Effect<unknown, E>) {
  it(name, () => Effect.runPromise(test));
}

describe('production', () => {
  check(
    'reads everything it needs, once',
    Effect.gen(function* () {
      const settings = yield* read('prod', complete, OWN_URL);
      expect(settings.prod).toBe(true);
      expect(settings.apiUrl.href).toBe('https://api.gloups.app/');
      expect(Option.map(settings.webUrl, ({ href }) => href)).toEqual(Option.some('https://my.gloups.app/'));
      expect(Redacted.value(settings.authSecret)).toBe(AUTH_SECRET);
      const google = Option.getOrThrow(settings.google);
      expect(google.clientIds).toEqual(['web.synthetic', 'ios.synthetic']);
      expect(Option.map(google.webSecret, Redacted.value)).toEqual(Option.some('synthetic-google-secret'));
      const apple = Option.getOrThrow(settings.apple);
      expect(apple.audiences).toEqual(['app.gloups.synthetic', 'app.gloups.synthetic.web']);
      expect(Option.getOrThrow(apple.web)).toEqual({
        serviceId: 'app.gloups.synthetic.web',
        teamId: 'SYNTHTEAM1',
        keyId: 'SYNTHKEY01',
        privateKey: Redacted.make(APPLE_PRIVATE_KEY),
      });
      expect(Option.map(settings.storeSecret, Redacted.value)).toEqual(Option.some('synthetic-webhook-secret'));
    }),
  );

  check(
    'keeps its addresses whatever the environment says',
    Effect.gen(function* () {
      const settings = yield* read(
        'prod',
        { ...complete, BETTER_AUTH_URL: 'https://elsewhere.example', GLOUPS_WEB_URL: 'https://elsewhere.example' },
        OWN_URL,
      );
      expect(settings.apiUrl.origin).toBe('https://api.gloups.app');
      expect(Option.getOrThrow(settings.webUrl).origin).toBe('https://my.gloups.app');
    }),
  );

  check(
    'sends its telemetry nowhere but where the stack binds it',
    Effect.gen(function* () {
      const settings = yield* read('prod', { ...complete, GLOUPS_TELEMETRY_URL: 'http://127.0.0.1:4318' });
      expect(settings.telemetryUrl).toEqual(Option.none());
    }),
  );

  check(
    'names every secret that is missing, at once',
    Effect.gen(function* () {
      const message = yield* refused('prod', {});
      for (const name of names) expect(message).toContain(name);
    }),
  );

  for (const name of names) {
    check(
      `refuses ${name} when it is unset or empty, naming nothing else`,
      Effect.gen(function* () {
        // GitHub hands an unset secret over as empty text.
        const message = yield* refused('prod', { ...complete, [name]: '' });
        expect(message).toContain(name);
        for (const other of names) if (other !== name) expect(message).not.toContain(other);
      }),
    );
  }

  check(
    'needs the key of Claude only when Claude answers',
    Effect.gen(function* () {
      const claude = { ...complete, GLOUPS_AI_PROVIDER: 'anthropic' };
      for (const env of [claude, { ...claude, ANTHROPIC_API_KEY: '' }]) {
        const message = yield* refused('prod', env);
        expect(message).toContain('ANTHROPIC_API_KEY');
      }
      yield* read('prod', { ...claude, ANTHROPIC_API_KEY: 'synthetic-model-key' });
      const gemma = yield* refused('prod', {});
      expect(gemma).not.toContain('ANTHROPIC_API_KEY');
    }),
  );

  check(
    'stops at a model provider nobody defined',
    Effect.gen(function* () {
      const message = yield* refused('prod', { ...complete, GLOUPS_AI_PROVIDER: 'claude' });
      expect(message).toContain('GLOUPS_AI_PROVIDER');
    }),
  );

  check(
    "refuses a key it cannot sign Apple's secret with, without showing it",
    Effect.gen(function* () {
      for (const key of ['synthetic-apple-key', Str.slice(APPLE_PRIVATE_KEY, 0, -40)]) {
        const message = yield* refused('prod', { ...complete, APPLE_PRIVATE_KEY: key });
        expect(message).toContain('APPLE_PRIVATE_KEY');
        expect(message).not.toContain(key);
      }
    }),
  );

  check(
    'refuses a sign-in secret too short to sign with, without showing it',
    Effect.gen(function* () {
      const message = yield* refused('prod', { ...complete, BETTER_AUTH_SECRET: 'too-short' });
      expect(message).toContain('BETTER_AUTH_SECRET');
      expect(message).not.toContain('too-short');
    }),
  );
});

describe('any other stage', () => {
  check(
    'starts with the sign-in secret alone, and leaves out what is not set up',
    Effect.gen(function* () {
      const settings = yield* read('dev_sam', { BETTER_AUTH_SECRET: AUTH_SECRET });
      expect(settings).toMatchObject({
        prod: false,
        google: Option.none(),
        apple: Option.none(),
        storeSecret: Option.none(),
        telemetryUrl: Option.none(),
        cutover: 'open',
      });
      expect(settings.apiUrl.origin).toBe('http://127.0.0.1:3000');
      expect(Option.getOrThrow(settings.webUrl).origin).toBe('http://127.0.0.1:3001');
      yield* refused('dev_sam', {}).pipe(Effect.map((answer) => expect(answer).toContain('BETTER_AUTH_SECRET')));
    }),
  );

  check(
    'keeps a provider to the phone when its web half is incomplete',
    Effect.gen(function* () {
      const settings = yield* read('pr-7', { ...complete, APPLE_PRIVATE_KEY: '', GOOGLE_CLIENT_SECRET: '' });
      expect(Option.getOrThrow(settings.google).webSecret).toEqual(Option.none());
      expect(Option.getOrThrow(settings.apple).web).toEqual(Option.none());
    }),
  );

  check(
    'answers at the address it was deployed to, and knows no web address until told',
    Effect.gen(function* () {
      const preview = yield* read('pr-7', complete, OWN_URL);
      expect(preview.apiUrl.origin).toBe(OWN_URL);
      expect(preview.webUrl).toEqual(Option.none());

      const test = yield* read(
        'test_sam',
        { ...complete, BETTER_AUTH_URL: 'http://localhost:4600', GLOUPS_WEB_URL: 'http://localhost:3901' },
        OWN_URL,
      );
      expect(test.apiUrl.origin).toBe('http://localhost:4600');
      expect(Option.getOrThrow(test.webUrl).origin).toBe('http://localhost:3901');
    }),
  );
});

describe('the cutover', () => {
  const at = (stage: string, env: Record<string, string> = {}) => cutover(stage).pipe(provided(env));

  check(
    'keeps production closed, and every other stage open, until told',
    Effect.gen(function* () {
      yield* at('prod').pipe(Effect.map((answer) => expect(answer).toBe('off')));
      yield* at('prod', { GLOUPS_CUTOVER: 'open' }).pipe(Effect.map((answer) => expect(answer).toBe('open')));
      yield* at('staging').pipe(Effect.map((answer) => expect(answer).toBe('open')));
      yield* at('staging', { GLOUPS_CUTOVER: 'importing' }).pipe(Effect.map((answer) => expect(answer).toBe('importing')));
    }),
  );

  check(
    'refuses a value it does not know',
    refused('prod', { ...complete, GLOUPS_CUTOVER: 'opne' }).pipe(
      Effect.map((answer) => expect(answer).toContain('GLOUPS_CUTOVER')),
    ),
  );

  check(
    'imports only behind a secret',
    Effect.gen(function* () {
      const importing = { ...complete, GLOUPS_CUTOVER: 'importing' };
      for (const stage of ['prod', 'staging']) {
        yield* refused(stage, importing).pipe(Effect.map((answer) => expect(answer).toContain('GLOUPS_IMPORT_SECRET')));
      }
      const settings = yield* read('prod', { ...importing, GLOUPS_IMPORT_SECRET: 'synthetic-import-secret' });
      expect(Option.map(settings.importSecret, Redacted.value)).toEqual(Option.some('synthetic-import-secret'));
    }),
  );

  check(
    'forgets the import secret once the import is over',
    Effect.gen(function* () {
      const settings = yield* read('prod', { ...complete, GLOUPS_IMPORT_SECRET: 'synthetic-import-secret' });
      expect(settings.importSecret).toEqual(Option.none());
    }),
  );

  check(
    "holds the owner's secret for as long as it is set, at any stage and in any state",
    Effect.gen(function* () {
      const without = yield* read('prod', complete);
      expect(without.ownerSecret).toEqual(Option.none());
      const empty = yield* read('prod', { ...complete, GLOUPS_OWNER_SECRET: '' });
      expect(empty.ownerSecret).toEqual(Option.none());
      const set = yield* read('prod', { ...complete, GLOUPS_CUTOVER: 'open', GLOUPS_OWNER_SECRET: 'synthetic-owner-secret' });
      expect(Option.map(set.ownerSecret, Redacted.value)).toEqual(Option.some('synthetic-owner-secret'));
    }),
  );
});
