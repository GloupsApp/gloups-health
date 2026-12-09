import { BunHttpServer } from '@effect/platform-bun';
import { ConfigProvider, Effect, Layer, ManagedRuntime, Option } from 'effect';
import { HttpRouter, HttpServer } from 'effect/http';
import type { Agent } from './ai/agent';
import { catalogImagesLayer } from './catalog/infrastructure/disk-catalog-images';
import { offlineCatalogLayer } from './catalog/infrastructure/disk-offline-catalog';
import { appConfig } from './config';
import { Database, databaseLayer } from './db/database';
import { apiRoutes } from './http/routes';
import { photoStorageLayer } from './logging/infrastructure/analysis/disk-photo-storage';
import { mobileEventSinkLayer } from './observability/mobile-events';
import { runtimeMetricsLayer } from './observability/runtime-metrics';
import { telemetryLayer } from './observability/telemetry';
import { outboundLayer, servicesLayer } from './services';

interface ServerOptions {
  readonly port?: number;
  readonly hostname?: string;
  readonly agent?: Agent['Service'];
  /** Answers in place of the outside services. */
  readonly fetch?: typeof globalThis.fetch;
}

export function apiLayer(options: ServerOptions = {}, provider = ConfigProvider.fromEnv()) {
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
      ).pipe(
        Layer.provide(
          Layer.merge(servicesLayer(config, storage, options.agent), mobileEventSinkLayer(config.telemetry)),
        ),
        Layer.provide(outboundLayer(options.fetch)),
      );

      return Layer.merge(
        HttpRouter.serve(routes, {
          disableLogger: true,
          disableListenLog: testing,
        }),
        runtimeMetricsLayer(config.telemetry),
      ).pipe(
        Layer.provideMerge(BunHttpServer.layer({ port: options.port ?? config.port, hostname: options.hostname })),
        Layer.provideMerge(databaseLayer(config.databaseUrl)),
        Layer.provide(telemetryLayer(config.telemetry)),
      );
    }),
  );
}

export async function startApi(
  provider: ConfigProvider.ConfigProvider,
  options: Omit<ServerOptions, 'hostname'> = {},
) {
  const runtime = ManagedRuntime.make(apiLayer({ hostname: '127.0.0.1', ...options }, provider));
  try {
    const { db, address } = await runtime.runPromise(
      Effect.gen(function* () {
        const db = yield* Database;
        const { address } = yield* HttpServer.HttpServer;
        return { db, address };
      }),
    );
    if (address._tag === 'UnixPathAddress') throw new Error('Expected an HTTP listener on a TCP port');

    return { db, url: `http://127.0.0.1:${address.port}`, close: () => runtime.dispose() };
  } catch (error) {
    await runtime.dispose();
    throw error;
  }
}
