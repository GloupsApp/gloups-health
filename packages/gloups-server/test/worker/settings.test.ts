import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Test from '@alchemy.run/test/Bun';
import * as Alchemy from 'alchemy';
import { expect } from 'bun:test';
import { ConfigProvider, Effect } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';
import SettingsProbe from './settings.worker.ts';

const AUTH_SECRET = 'synthetic-secret-synthetic-secret-0001';

const Stack = Alchemy.Stack(
  'SettingsProbe',
  { providers: Cloudflare.providers(), state: Alchemy.inMemoryState() },
  Effect.gen(function* () {
    const { url } = yield* SettingsProbe;
    return { url: url.as<string>() };
  }),
);

const { test, deploy } = Test.make({
  providers: Cloudflare.providers(),
  state: Alchemy.inMemoryState(),
  dev: true,
});

/** What the deploy finds, and nothing of this machine's own. */
const environment = (env: Record<string, string>) =>
  Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env }));

test(
  'a deploy of production without its secrets stops before anything is created, and names them',
  Effect.gen(function* () {
    const failure = yield* deploy(Stack, { stage: 'prod' }).pipe(environment({}), Effect.sandbox, Effect.flip);
    const message = String(failure);
    for (const name of [
      'ANTHROPIC_API_KEY',
      'APPLE_AUDIENCES',
      'APPLE_KEY_ID',
      'APPLE_PRIVATE_KEY',
      'APPLE_TEAM_ID',
      'APPLE_WEB_SERVICE_ID',
      'BETTER_AUTH_SECRET',
      'GOOGLE_CLIENT_IDS',
      'GOOGLE_CLIENT_SECRET',
      'REVENUECAT_API_KEY',
      'REVENUECAT_PROJECT_ID',
      'REVENUECAT_WEBHOOK_SECRET',
    ]) {
      expect(message).toContain(name);
    }
  }),
);

test(
  'the running Worker holds what its deploy read, and knows its own address',
  Effect.gen(function* () {
    const env = { BETTER_AUTH_SECRET: AUTH_SECRET, GOOGLE_CLIENT_IDS: 'web.synthetic' };
    const { url } = yield* deploy(Stack, { stage: 'pr-7' }).pipe(environment(env));
    const response = yield* HttpClient.get(url);
    const found = yield* response.json;
    expect(found).toEqual({ apiUrl: new URL(url).href, authSecret: AUTH_SECRET, google: true, store: false });
  }).pipe(Effect.provide(FetchHttpClient.layer)),
  { timeout: 120_000 },
);
