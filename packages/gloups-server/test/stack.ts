import * as Cloudflare from '@alchemy.run/cloudflare';
import * as DomainCloudflare from '@alchemy.run/domain/Cloudflare';
import * as Alchemy from 'alchemy';
import type { ActionLike, ResourceBinding, ResourceLike } from 'alchemy';
import type { Output } from 'alchemy/Output';
import { PlatformServices } from 'alchemy/Util/PlatformServices';
import { type Config, ConfigProvider, Effect, Layer, type Scope } from 'effect';
import { FetchHttpClient } from 'effect/http';
import GloupsWorker from '../src/GloupsWorker.ts';

/** `stacks/web.ts`, which lives outside this package, so TypeScript is told what the test uses of it. */
interface WebStack {
  readonly GloupsMy: (
    api: Effect.Success<typeof GloupsWorker>,
  ) => Effect.Effect<{ readonly url: Output }, Config.ConfigError, Cloudflare.Providers | Alchemy.Stack>;
}
const { GloupsMy }: WebStack = await import(new URL('../../../stacks/web.ts', import.meta.url).pathname);

export const providers = Layer.mergeAll(Cloudflare.providers(), DomainCloudflare.providers());

/**
 * The API and the web as `alchemy.run.ts` declares them, in local workerd. The
 * root's own stack keeps its state on Cloudflare, so it asks for an account.
 */
export const Stack = Alchemy.Stack(
  'GloupsLocal',
  { providers, state: Alchemy.inMemoryState() },
  Effect.gen(function* () {
    const api = yield* GloupsWorker;
    const web = yield* GloupsMy(api);
    return { api: api.url.as<string>(), web: web.url.as<string>() };
  }),
);

/** The API alone. */
export const ApiStack = Alchemy.Stack(
  'GloupsApiLocal',
  { providers, state: Alchemy.inMemoryState() },
  Effect.map(GloupsWorker, ({ url }) => ({ api: url.as<string>() })),
);

/** What a deploy is told, and nothing of this machine's own. */
export const configured = (env: Readonly<Record<string, string>>) =>
  Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env }));

const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);

/** Nothing here opens anything. Production refuses to deploy without them, or with a key that cannot sign. */
export const SECRETS = {
  BETTER_AUTH_SECRET: 'synthetic-secret-synthetic-secret-0001',
  ANTHROPIC_API_KEY: 'synthetic',
  GOOGLE_CLIENT_IDS: 'synthetic',
  GOOGLE_CLIENT_SECRET: 'synthetic',
  APPLE_AUDIENCES: 'synthetic',
  APPLE_WEB_SERVICE_ID: 'synthetic',
  APPLE_TEAM_ID: 'synthetic',
  APPLE_KEY_ID: 'synthetic',
  APPLE_PRIVATE_KEY: Buffer.from(await crypto.subtle.exportKey('pkcs8', pair.privateKey)).toString('base64'),
  REVENUECAT_API_KEY: 'synthetic',
  REVENUECAT_PROJECT_ID: 'synthetic',
  REVENUECAT_WEBHOOK_SECRET: 'synthetic',
};

/** What `alchemy.run.ts` declares. */
export type Declaration = Effect.Effect<unknown, Config.ConfigError, Scope.Scope>;

/** All that a stage declares, by logical id. Declaring calls no provider. */
export const declaredBy = (declaration: Declaration) => (stage: string, env: Readonly<Record<string, string>> = {}) => {
  const resources: Record<string, ResourceLike> = {};
  const bindings: Record<string, ResourceBinding[]> = {};
  const actions: Record<string, ActionLike> = {};
  return declaration.pipe(
    Effect.scoped,
    Effect.provide([PlatformServices, FetchHttpClient.layer]),
    Effect.provideService(Alchemy.Stack, { name: 'Gloups', stage, resources, bindings, actions }),
    Effect.provideService(Alchemy.Stage, stage),
    Effect.provideService(Cloudflare.CloudflareEnvironment, Effect.succeed({ accountId: 'synthetic' })),
    configured({ ...SECRETS, REVENUECAT_PROJECT_ID: 'synthetic', ...env }),
    Effect.as({ resources, bindings, actions }),
  );
};
