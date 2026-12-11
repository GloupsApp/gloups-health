import { BunFileSystem, BunPath } from '@effect/platform-bun';
import type { Agent } from '../src/ai/agent';
import { startApi } from '../src/app';
import type { MobileEventSink } from '../src/observability/mobile-events';
import { Config, ConfigProvider, Effect, FileSystem, Function, Layer, Option, Path } from 'effect';
import { FetchHttpClient, HttpClient } from 'effect/http';

const testDatabaseUrl = Config.NonEmptyString('TEST_DATABASE_URL').pipe(
  Effect.catch(() => Effect.die(new Error('Set TEST_DATABASE_URL to a disposable, migrated PostgreSQL database.'))),
);

// Under `bun test --parallel`, scripts/test-e2e.ts gives each worker its own
// copy of the database, named after the worker's number.
const databaseUrl = Effect.gen(function* () {
  const url = yield* testDatabaseUrl;
  const worker = yield* Config.option(Config.String('BUN_TEST_WORKER_ID'));
  return Option.match(worker, { onNone: () => url, onSome: (number) => workerDatabaseUrl(url, number) });
}).pipe(Effect.orDie);

function workerDatabaseUrl(url: string, worker: string) {
  const parsed = new URL(url);
  parsed.pathname = `${parsed.pathname}_${worker}`;
  return parsed.toString();
}

export interface TestApiOptions {
  readonly agent?: Agent['Service'];
  readonly overrides?: NodeJS.ProcessEnv;
  readonly fetch?: typeof globalThis.fetch;
  readonly mobileEventSink?: Layer.Layer<MobileEventSink>;
}

const disk = Layer.mergeAll(BunFileSystem.layer, BunPath.layer);

/**
 * The started API with its settings and a `close` that runs a cleanup first,
 * then stops the API and removes its directories, whatever fails.
 */
function withClose<Api extends { close: () => Promise<void> }, Env>(
  api: Api,
  env: Env,
  removeDir: Effect.Effect<void>,
) {
  const closeEffect = <E = never>(cleanup: Effect.Effect<unknown, E> = Effect.void) =>
    cleanup.pipe(Effect.asVoid, Effect.ensuring(Effect.promise(() => api.close()).pipe(Effect.ensuring(removeDir))));
  return {
    ...api,
    env,
    closeEffect,
    close: (cleanup?: () => Promise<void>) =>
      closeEffect(cleanup === undefined ? Effect.void : Effect.promise(cleanup)).pipe(Effect.runPromise),
  };
}

/**
 * The API on a free port, against this worker's database, with its own
 * directories for photos and the catalog. For a test written with `Effect.gen`.
 */
export const makeTestApi = ({ agent, overrides = {}, fetch, mobileEventSink }: TestApiOptions = {}) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const url = yield* databaseUrl;
    const dir = yield* fs.makeTempDirectory({ prefix: 'gloups-e2e-' }).pipe(Effect.orDie);
    const removeDir = fs.remove(dir, { recursive: true, force: true }).pipe(Effect.orDie);
    const env = {
      NODE_ENV: 'test',
      ...overrides,
      DATABASE_URL: url,
      BETTER_AUTH_SECRET: 'synthetic-test-secret-of-at-least-32-bytes',
      BETTER_AUTH_URL: 'http://localhost:3000',
      GOOGLE_CLIENT_IDS: 'synthetic-google-client.apps.googleusercontent.com',
      APPLE_AUDIENCES: 'app.gloups.synthetic',
      GLOUPS_PHOTO_DIR: path.join(dir, 'photos'),
      GLOUPS_CATALOG_DIR: path.join(dir, 'catalog'),
    };
    const api = yield* Effect.promise(() =>
      startApi(ConfigProvider.fromEnvRecord(env), { port: 0, agent, fetch, mobileEventSink }),
    ).pipe(Effect.onError(() => removeDir));

    return withClose(api, env, removeDir);
  }).pipe(Effect.provide(disk));

export type TestApi = Effect.Success<ReturnType<typeof makeTestApi>>;

const isAgent = (value: unknown) => typeof value === 'object' && value !== null && 'converse' in value;

/** {@link makeTestApi}, as a promise. */
export const startTestApi: {
  (
    agent?: Agent['Service'],
    overrides?: NodeJS.ProcessEnv,
    fetch?: typeof globalThis.fetch,
    mobileEventSink?: Layer.Layer<MobileEventSink>,
  ): Promise<TestApi>;
  (
    overrides?: NodeJS.ProcessEnv,
    fetch?: typeof globalThis.fetch,
    mobileEventSink?: Layer.Layer<MobileEventSink>,
  ): (agent?: Agent['Service']) => Promise<TestApi>;
} = Function.dual(
  // Called with no agent, or with one, the API starts; called with settings first, it waits for the agent.
  (args) => args.length === 0 || args[0] === undefined || isAgent(args[0]),
  (
    agent?: Agent['Service'],
    overrides?: NodeJS.ProcessEnv,
    fetch?: typeof globalThis.fetch,
    mobileEventSink?: Layer.Layer<MobileEventSink>,
  ) => Effect.runPromise(makeTestApi({ agent, overrides, fetch, mobileEventSink })),
);

/**
 * A test, or a hook, written as an Effect generator, run as the promise
 * `bun:test` waits for. It may call the API with the `HttpClient`, which
 * sends with `fetch`.
 */
export function testEffect<Eff extends Effect.Effect<unknown, unknown, HttpClient.HttpClient>, A>(
  body: () => Generator<Eff, A, never>,
): () => Promise<A>;
export function testEffect<E>(
  body: () => Generator<Effect.Effect<unknown, E, HttpClient.HttpClient>, unknown, never>,
): () => Promise<unknown> {
  // A failure rejects the promise with the error itself, as a thrown error would.
  return () => Effect.gen(body).pipe(Effect.orDie, Effect.provide(FetchHttpClient.layer), Effect.runPromise);
}
