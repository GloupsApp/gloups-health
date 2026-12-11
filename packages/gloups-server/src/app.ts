import { BunHttpServer } from '@effect/platform-bun';
import { ConfigProvider, Effect, Layer, ManagedRuntime, Option, Predicate } from 'effect';
import { dual } from 'effect/Function';
import { HttpRouter, HttpServer } from 'effect/http';
import type { Agent } from './ai/agent';
import { catalogImagesLayer } from './catalog/infrastructure/disk-catalog-images';
import { offlineCatalogLayer } from './catalog/infrastructure/disk-offline-catalog';
import { appConfig } from './config';
import { Database, databaseLayer } from './db/database';
import { apiRoutes } from './http/routes';
import { photoStorageLayer } from './logging/infrastructure/analysis/disk-photo-storage';
import { type MobileEventSink, noopMobileEventSinkLayer } from './observability/mobile-events';
import { telemetryLayer } from './observability/telemetry';
import { outboundLayer, servicesLayer } from './services';

interface ServerOptions {
  readonly port?: number;
  readonly hostname?: string;
  readonly agent?: Agent['Service'];
  /** Answers in place of the outside services. */
  readonly fetch?: typeof globalThis.fetch;
  readonly mobileEventSink?: Layer.Layer<MobileEventSink>;
}

/** A config provider, told apart from server options by its `load`. */
const isProvider = (value: unknown): value is ConfigProvider.ConfigProvider => Predicate.hasProperty(value, 'load');

type Api = ReturnType<typeof serveApi>;

/** The API, configured from the environment unless a provider is given. */
export const apiLayer: {
  (options?: ServerOptions, provider?: ConfigProvider.ConfigProvider): Api;
  (provider: ConfigProvider.ConfigProvider | undefined): (options?: ServerOptions) => Api;
} = dual(
  // Only the pipeable form starts with the provider, alone.
  (args) => !(args.length === 1 && isProvider(args[0])),
  serveApi,
);

function serveApi(options: ServerOptions = {}, provider = ConfigProvider.fromEnv()) {
  return Layer.unwrap(
    Effect.gen(function* () {
      const config = yield* appConfig.parse(provider);
      const testing = config.billing.environment === 'test';
      const storage = {
        photoStorage: photoStorageLayer(config.photoDirectory),
        catalogImages: catalogImagesLayer(config.catalog),
        offlineCatalog: offlineCatalogLayer(config.catalog.directory),
      };
      const routes = apiRoutes(
        config.billing,
        !testing,
        Option.getOrUndefined(config.auth.webUrl)?.origin,
        undefined,
      ).pipe(
        Layer.provide(
          Layer.merge(
            servicesLayer(config, storage, options.agent),
            options.mobileEventSink ?? noopMobileEventSinkLayer,
          ),
        ),
        Layer.provide(outboundLayer(options.fetch)),
      );

      return HttpRouter.serve(routes, {
        disableLogger: true,
        disableListenLog: testing,
      }).pipe(
        Layer.provideMerge(BunHttpServer.layer({ port: options.port ?? config.port, hostname: options.hostname })),
        Layer.provideMerge(databaseLayer(config.databaseUrl)),
        Layer.provide(telemetryLayer(config.telemetry)),
      );
    }),
  );
}

type StartOptions = Omit<ServerOptions, 'hostname'>;

interface StartedApi {
  readonly db: Database['Service'];
  readonly url: string;
  readonly close: () => Promise<void>;
}

/** Serves the API on the loopback address, for a test. A failed start leaves nothing running. */
export const startApi: {
  (provider: ConfigProvider.ConfigProvider, options?: StartOptions): Promise<StartedApi>;
  (options?: StartOptions): (provider: ConfigProvider.ConfigProvider) => Promise<StartedApi>;
} = dual((args) => isProvider(args[0]), start);

function start(provider: ConfigProvider.ConfigProvider, options: StartOptions = {}): Promise<StartedApi> {
  const runtime = ManagedRuntime.make(apiLayer({ hostname: '127.0.0.1', ...options }, provider));
  return runtime
    .runPromise(
      Effect.gen(function* () {
        const db = yield* Database;
        const { address } = yield* HttpServer.HttpServer;
        return { db, address };
      }),
    )
    .then(({ db, address }) => {
      if (address._tag === 'UnixPathAddress') throw new Error('Expected an HTTP listener on a TCP port');
      return { db, url: `http://127.0.0.1:${address.port}`, close: () => runtime.dispose() };
    })
    .catch((error: unknown) =>
      runtime.dispose().then(() => {
        throw error;
      }),
    );
}
