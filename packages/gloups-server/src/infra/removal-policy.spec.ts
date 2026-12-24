import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Alchemy from 'alchemy';
import type { ResourceLike } from 'alchemy';
import * as RemovalPolicy from 'alchemy/RemovalPolicy';
import { describe, expect, it } from 'bun:test';
import { ConfigProvider, Effect, Record as Rec } from 'effect';
import Api from '../worker';

/** What each resource of the API would undergo once it leaves the stack, declared as `alchemy.run.ts` does. */
function policies(stage: string) {
  const resources: Record<string, ResourceLike> = {};
  return Api.pipe(
    RemovalPolicy.retain(stage === 'prod'),
    // Declaring never calls a provider, so none is registered.
    Effect.provideService(Cloudflare.Providers, { kind: 'ProviderCollection', get: () => undefined, providers: {} }),
    Effect.provideService(Alchemy.Stack, { name: 'Gloups', stage, resources, bindings: {}, actions: {} }),
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown({
        GLOUPS_STAGE: stage,
        ANTHROPIC_API_KEY: 'synthetic',
        BETTER_AUTH_SECRET: 'synthetic-secret-synthetic-secret',
      }),
    ),
    Effect.as(resources),
    Effect.map(Rec.map((resource) => resource.RemovalPolicy)),
  );
}

describe('the removal policy of the API resources', () => {
  it('keeps the live API and its database running when production drops them', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const found = yield* policies('prod');

        expect(found).toEqual({
          GloupsApi: 'retain',
          GloupsHyperdrive: 'retain',
          GloupsDb: 'retain',
          GloupsPhotos: 'destroy',
          GloupsCatalog: 'destroy',
          GloupsTraces: 'destroy',
          GloupsLogs: 'destroy',
          GloupsMetrics: 'destroy',
          GloupsAxiomIngest: 'destroy',
        });
      }),
    ));

  it('deletes everything a preview created', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const found = yield* policies('pr-1');

        expect(Rec.filter(found, (policy) => policy !== 'destroy')).toEqual({});
      }),
    ));
});
