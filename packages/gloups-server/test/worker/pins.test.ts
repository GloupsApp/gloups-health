import { describe, expect, it } from 'bun:test';
import * as Test from '@alchemy.run/test/Bun';
import * as Alchemy from 'alchemy';
import { tryFindProviderRegistrationByType } from 'alchemy/Provider';
import type { StackServices } from 'alchemy/Stack';
import { Array as Arr, Cause, type Config, Effect, Exit, type Layer, Option, Predicate, Record as Rec, String as Str } from 'effect';
import { type Declaration, declaredBy } from '../stack.ts';

/** The root's stack, which lives outside this package. Declaring it calls no provider. */
const {
  gloups,
  providers,
}: {
  readonly gloups: Declaration;
  readonly providers: Layer.Layer<never, never, StackServices>;
} = await import(new URL('../../../../alchemy.run.ts', import.meta.url).pathname);

const declared = declaredBy(gloups);
type Declared = Effect.Success<ReturnType<typeof declared>>;

const { test } = Test.make({ providers, state: Alchemy.inMemoryState() });

const run = (name: string, check: () => Effect.Effect<void, Config.ConfigError>) => it(name, () => Effect.runPromise(check()));

const propsOf = ({ resources }: Declared, id: string): Record<string, unknown> => resources[id]?.Props ?? {};

interface Binding {
  readonly type: string;
  readonly name: string;
  readonly className?: string;
  readonly text?: unknown;
}
const boundTo = ({ bindings }: Declared, id: string, type: string) =>
  Arr.filter(
    Arr.flatMap(bindings[id] ?? [], ({ data }): readonly Binding[] => data.bindings ?? []),
    (binding) => binding.type === type,
  );

const policiesOf = ({ resources }: Declared) => Rec.map(resources, (resource) => resource.RemovalPolicy);

describe('production', () => {
  run('keeps the journal under names that never change, in the EU', () =>
    Effect.gen(function* () {
      const found = yield* declared('prod');
      expect(found.resources['Gloups']?.Type).toBe('Cloudflare.Worker');
      const classes = Arr.map(boundTo(found, 'Gloups', 'durable_object_namespace'), ({ className }) => className);
      expect(new Set(classes)).toEqual(new Set(['Gloups.Domain', 'CallCounter']));
      // The framework names it after the jurisdiction the journal's objects are kept in.
      expect(propsOf(found, 'AlchemyDomainMigrationEu')).toMatchObject({ jurisdiction: 'eu' });
    }),
  );

  run('keeps accounts, the catalogue and photos in the EU, in the buckets it already has', () =>
    Effect.gen(function* () {
      const found = yield* declared('prod');
      for (const id of ['AccountsDb', 'LibraryDb']) {
        expect(found.resources[id]?.Type).toBe('Cloudflare.D1Database');
        expect(propsOf(found, id)).toMatchObject({ jurisdiction: 'eu' });
      }
      for (const id of ['GloupsPhotos', 'GloupsCatalog']) {
        expect(found.resources[id]?.Type).toBe('Cloudflare.R2.Bucket');
        expect(propsOf(found, id)).toEqual({ jurisdiction: 'eu', locationHint: 'weur', forceDestroy: false });
      }
    }),
  );

  run('refuses a deploy that would lose what people keep, and can still change its telemetry', () =>
    Effect.gen(function* () {
      const found = yield* declared('prod');
      expect(policiesOf(found)).toEqual({
        Gloups: 'protect',
        AccountsDb: 'protect',
        LibraryDb: 'protect',
        GloupsPhotos: 'protect',
        GloupsCatalog: 'protect',
        AlchemyDomainMigrationEu: 'protect',
        'Gloups.DomainBackfill': 'protect',
        'Gloups.DomainBackfillRun': 'protect',
        GloupsZone: 'retain',
        GloupsBillingWebhook: 'retain',
        GloupsTraces: 'destroy',
        GloupsLogs: 'destroy',
        GloupsMetrics: 'destroy',
        GloupsAxiomIngest: 'destroy',
        GloupsMy: 'destroy',
        GloupsFront: 'destroy',
      });
    }),
  );

  run('leaves no address in the logs of Cloudflare', () =>
    Effect.gen(function* () {
      const found = yield* declared('prod');
      for (const id of ['Gloups', 'GloupsMy', 'GloupsFront']) {
        expect(propsOf(found, id)).toMatchObject({ observability: { enabled: false } });
      }
    }),
  );

  run('answers at its addresses only once its data moves, and always hears the store at the same one', () =>
    Effect.gen(function* () {
      const moved = { api: [{ pattern: 'api.gloups.app/*' }], web: [{ pattern: 'my.gloups.app/*' }] };
      const stages = [
        [{}, { api: [], web: [] }],
        [{ GLOUPS_CUTOVER: 'off' }, { api: [], web: [] }],
        [{ GLOUPS_CUTOVER: 'importing', GLOUPS_IMPORT_SECRET: 'synthetic' }, moved],
        [{ GLOUPS_CUTOVER: 'open' }, moved],
      ] as const;
      for (const [env, routes] of stages) {
        const found = yield* declared('prod', env);
        expect({ api: propsOf(found, 'Gloups')['routes'], web: propsOf(found, 'GloupsMy')['routes'] }).toEqual(routes);
        // The old Workers hold the domains: a second holder would stop the deploy.
        for (const id of ['Gloups', 'GloupsMy']) expect(propsOf(found, id)).not.toHaveProperty('domain');
        expect(propsOf(found, 'GloupsBillingWebhook')).toMatchObject({
          environment: null,
          name: 'Gloups billing',
          url: 'https://api.gloups.app/billing/webhook',
        });
        expect(propsOf(found, 'GloupsMy')['env']).toMatchObject({ VITE_GLOUPS_API_URL: 'https://api.gloups.app' });
      }
    }),
  );

  run('asks the real model, as its rehearsal does, and no preview does', () =>
    Effect.gen(function* () {
      // Only the invented answers read this setting, and they refuse a word they do not know.
      const invents = (stage: string) =>
        declared(stage, { GLOUPS_AI_SCRIPT: 'nonsense' }).pipe(
          Effect.exit,
          Effect.map((exit) => Exit.isFailure(exit) && exit.cause.pipe(Cause.pretty, Str.includes('GLOUPS_AI_SCRIPT'))),
        );
      yield* declared('prod', { GLOUPS_AI_SCRIPT: 'nonsense' });
      yield* declared('staging', { GLOUPS_AI_SCRIPT: 'nonsense' });
      const preview = yield* invents('pr-7');
      expect(preview).toBe(true);
    }),
  );

  run('asks Gemma through a binding of its own, and Claude through none', () =>
    Effect.gen(function* () {
      const askedBy = (stage: string, env: Readonly<Record<string, string>> = {}) =>
        Effect.map(declared(stage, env), (found) => ({
          bound: Arr.map(boundTo(found, 'Gloups', 'ai'), ({ name }) => name),
          holdsKey: Predicate.hasProperty(propsOf(found, 'Gloups')['env'], 'ANTHROPIC_API_KEY'),
        }));
      const key = { ANTHROPIC_API_KEY: 'synthetic' };
      for (const stage of ['prod', 'staging']) {
        // The key is among the secrets of every deploy: it is not given to a Worker with no use for it.
        const gemma = yield* askedBy(stage, key);
        expect(gemma).toEqual({ bound: ['AI'], holdsKey: false });
        const claude = yield* askedBy(stage, { ...key, GLOUPS_AI_PROVIDER: 'anthropic' });
        expect(claude).toEqual({ bound: [], holdsKey: true });
      }
      // Nothing imitates that binding: a local run that had it would ask the real account.
      for (const stage of ['pr-7', 'dev_sam']) {
        const scripted = yield* askedBy(stage, key);
        expect(scripted).toEqual({ bound: [], holdsKey: false });
      }
    }),
  );

  run('keeps the landing page at its address', () =>
    Effect.gen(function* () {
      const found = yield* declared('prod');
      expect(propsOf(found, 'GloupsFront')).toMatchObject({
        domain: { name: 'gloups.app', redirects: ['www.gloups.app'] },
        workersDev: false,
      });
    }),
  );

  run('runs beside its databases', () =>
    Effect.gen(function* () {
      const found = yield* declared('prod');
      for (const id of ['Gloups', 'GloupsMy', 'GloupsFront']) {
        expect(propsOf(found, id)).toMatchObject({ placement: { mode: 'targeted', region: 'aws:eu-central-1' } });
      }
    }),
  );

  test(
    'can change all it declares, and forget the database it no longer does',
    Effect.gen(function* () {
      const { resources, bindings } = yield* declared('prod');
      const types = Arr.dedupe([...Arr.map(Rec.values(resources), ({ Type }) => Type), 'Neon.Project']);
      expect(types).toContain('Cloudflare.Domain.Backfill');
      const missing = yield* Effect.filter(types, (type) =>
        Effect.map(tryFindProviderRegistrationByType(type), Option.isNone),
      ).pipe(
        Effect.provide(providers),
        Effect.provideService(Alchemy.Stack, { name: 'Gloups', stage: 'prod', resources, bindings, actions: {} }),
        Effect.provideService(Alchemy.Stage, 'prod'),
      );
      expect(missing).toEqual([]);
    }),
  );

  run('stops at a cutover nobody defined', () =>
    Effect.gen(function* () {
      const refusal = yield* declared('prod', { GLOUPS_CUTOVER: 'opened' }).pipe(Effect.sandbox, Effect.flip, Effect.orDie);
      expect(String(refusal)).toContain('GLOUPS_CUTOVER');
    }),
  );
});

describe('a preview', () => {
  run('goes without the secrets a pull request is not given', () =>
    declared('pr-7', { ANTHROPIC_API_KEY: '', GLOUPS_IMPORT_SECRET: '', GLOUPS_OWNER_SECRET: '' }).pipe(
      Effect.map(({ resources }) => expect(resources).toHaveProperty('Gloups')),
    ),
  );

  run('takes no address of production, and leaves nothing behind', () =>
    Effect.gen(function* () {
      const found = yield* declared('pr-7', { GLOUPS_CUTOVER: 'importing', GLOUPS_IMPORT_SECRET: 'synthetic' });
      for (const id of ['Gloups', 'GloupsMy']) expect(propsOf(found, id)).toMatchObject({ routes: [] });
      expect(Rec.filter(policiesOf(found), (policy) => policy !== 'destroy')).toEqual({});
      expect(propsOf(found, 'GloupsBillingWebhook')).toMatchObject({ environment: 'sandbox', name: 'Gloups billing (pr-7)' });
    }),
  );

  run('tells its API where its web is, unless told otherwise', () =>
    Effect.gen(function* () {
      const told = (found: Declared) =>
        Arr.length(Arr.filter(boundTo(found, 'Gloups', 'plain_text'), ({ name }) => name === 'GLOUPS_WEB_URL'));
      const preview = yield* declared('pr-7');
      expect(told(preview)).toBe(1);
      for (const [stage, env] of [
        ['pr-7', { GLOUPS_WEB_URL: 'https://web.example.test' }],
        ['dev_sam', {}],
        ['prod', {}],
      ] as const) {
        const found = yield* declared(stage, env);
        expect(told(found)).toBe(0);
      }
    }),
  );
});
