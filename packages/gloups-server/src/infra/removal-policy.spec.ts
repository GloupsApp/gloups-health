import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Alchemy from 'alchemy';
import type { ResourceBinding, ResourceLike } from 'alchemy';
import * as RemovalPolicy from 'alchemy/RemovalPolicy';
import { describe, expect, it } from 'bun:test';
import { Array as Arr, ConfigProvider, Effect, Record as Rec } from 'effect';
import Api from '../worker';

/** What the API declares, as `alchemy.run.ts` does: each resource, and what is bound to it. */
function declared(stage: string) {
  const resources: Record<string, ResourceLike> = {};
  const bindings: Record<string, ResourceBinding[]> = {};
  return Api.pipe(
    RemovalPolicy.retain(stage === 'prod'),
    // Declaring never calls a provider, so none is registered.
    Effect.provideService(Cloudflare.Providers, { kind: 'ProviderCollection', get: () => undefined, providers: {} }),
    Effect.provideService(Alchemy.Stack, { name: 'Gloups', stage, resources, bindings, actions: {} }),
    Effect.provideService(
      ConfigProvider.ConfigProvider,
      ConfigProvider.fromUnknown({
        GLOUPS_STAGE: stage,
        ANTHROPIC_API_KEY: 'synthetic',
        BETTER_AUTH_SECRET: 'synthetic-secret-synthetic-secret',
      }),
    ),
    Effect.as({ resources, bindings }),
  );
}

/** What each resource of the API would undergo once it leaves the stack. */
const policies = (stage: string) =>
  declared(stage).pipe(Effect.map(({ resources }) => Rec.map(resources, (resource) => resource.RemovalPolicy)));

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

describe('the call counters of the API', () => {
  it('belong to its Worker, strict for a few calls a minute', () =>
    Effect.runPromise(
      Effect.gen(function* () {
        const { bindings } = yield* declared('prod');
        const bound = Arr.flatMap(bindings['GloupsApi'] ?? [], ({ data }): { type: string; name: string }[] => data.bindings);
        const named = (type: string) => new Set(Arr.map(Arr.filter(bound, (one) => one.type === type), ({ name }) => name));

        expect(named('durable_object_namespace')).toEqual(new Set(['CallCounter']));
        expect(named('ratelimit')).toEqual(new Set(['RL_30', 'RL_60']));
      }),
    ));
});
