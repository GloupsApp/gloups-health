import * as Axiom from '@alchemy.run/axiom';
import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Drizzle from '@alchemy.run/drizzle/Postgres';
import * as Alchemy from 'alchemy';
import { RemovalPolicy } from 'alchemy/RemovalPolicy';
import { Config, Context, Effect, FileSystem, Layer, Option, Path, String as Str } from 'effect';
import { Etag, HttpPlatform, HttpRouter, HttpServerResponse } from 'effect/http';
import { digestToken } from './account/infrastructure/agent-grants';
import { KeepProducerAlive } from './ai/sse';
import { r2CatalogImagesLayer } from './catalog/infrastructure/r2-catalog-images';
import { r2OfflineCatalogLayer } from './catalog/infrastructure/r2-offline-catalog';
import { authConfig, billingConfig, catalogConfig, modelConfig, quotaConfig } from './config';
import { Database } from './db/database';
import { relations } from './db/relations';
import type { EdgeRateCheck } from './http/rate-limit';
import { apiRoutes } from './http/routes';
import { CallCounter } from './infra/call-counter';
import {
  AxiomIngest,
  AxiomLogs,
  AxiomMetrics,
  AxiomTraces,
  CatalogBucket,
  EU_PLACEMENT,
  Hyperdrive,
  MobileEvents,
  PhotosBucket,
} from './infra/resources';
import { withWorkerRuntime } from './infra/worker-runtime';
import { r2PhotoStorageLayer } from './logging/infrastructure/analysis/r2-photo-storage';
import { analyticsEngineMobileEventSinkLayer } from './observability/analytics-engine-mobile-events';
import { privateTracer } from './observability/private-tracer';
import { outboundLayer, servicesLayer } from './services';

const PROD_API_URL = 'https://api.gloups.app';
const PROD_WEB_URL = 'https://my.gloups.app';
const DEV_API_URL = 'http://127.0.0.1:3000';
const DEV_WEB_URL = 'http://127.0.0.1:3001';

const HttpPlatformWeb = HttpPlatform.layer.pipe(
  Layer.provide(Layer.merge(FileSystem.layerNoop({}), Etag.layerWeak)),
);

/**
 * Gloups HTTP API deployed as an Effect-native Cloudflare Worker.
 *
 * Infrastructure bindings (Neon EU Postgres via Hyperdrive, EU R2 buckets for
 * meal photos and catalog assets, Cloudflare Images for thumbnail resizing,
 * native Workers Rate Limit bindings, a Durable Object that counts strictly
 * where a few calls a minute are allowed, Analytics Engine for anonymous mobile
 * events, and Axiom OpenTelemetry traces, logs, and metrics filtered through
 * privateTracer) are declared in the Construction phase so deploy and runtime
 * share one type-checked program.
 */
export default class Api extends Cloudflare.Worker<Api>()(
  'GloupsApi',
  Alchemy.Stack.useSync(({ stage }) => ({
    main: import.meta.url,
    compatibility: {
      flags: ['nodejs_compat'],
      date: '2026-08-31',
    },
    placement: EU_PLACEMENT,
    ...(stage === 'prod'
      ? {
          domain: 'api.gloups.app',
          workersDev: false,
        }
      : {
          dev: {
            port: 3000,
          },
        }),
  })),
  Effect.gen(function* () {
    const stage = yield* Config.String('GLOUPS_STAGE').pipe(Config.withDefault('dev'));
    const prod = stage === 'prod';

    const hd = yield* Cloudflare.Hyperdrive.Connect(Hyperdrive);
    const db = yield* Drizzle.Postgres(hd.connectionString, {
      relations,
      client: {
        prepare: false,
        startupParameters: { timezone: 'UTC', search_path: 'public' },
      },
    }).pipe(Effect.orDie);

    const photosBucket = yield* Cloudflare.R2.ReadWriteBucket(PhotosBucket);
    const catalogBucket = yield* Cloudflare.R2.ReadWriteBucket(CatalogBucket);
    const images = yield* Cloudflare.Images.Images('IMAGES');
    const mobileEvents = yield* Cloudflare.AnalyticsEngine.WriteDataset(MobileEvents);

    const counters = yield* CallCounter;
    const rl30 = yield* Cloudflare.Workers.RateLimit('RL_30', { namespaceId: 1003, simple: { limit: 30, period: 60 } });
    const rl60 = yield* Cloudflare.Workers.RateLimit('RL_60', { namespaceId: 1004, simple: { limit: 60, period: 60 } });

    const edgeLimit: EdgeRateCheck = (key, maxPerMinute) => {
      // Rate limit namespaces are account-wide: a preview's callers must not spend production's budget.
      const caller = `${stage} ${key}`;
      const asked =
        maxPerMinute <= 10
          ? // Named after a digest: the key may hold an address.
            Effect.promise(() => digestToken(caller)).pipe(
              Effect.flatMap((name) => counters.jurisdiction('eu').getByName(name).take(maxPerMinute)),
            )
          : (maxPerMinute <= 30 ? rl30 : rl60)
              .limit({ key: caller })
              .pipe(Effect.map(({ success }) => success));
      return asked.pipe(
        withWorkerRuntime,
        // Nothing types how an object fails to answer. An outage must not become everyone's.
        Effect.catchCause(() => Effect.logWarning('edge rate limit check failed').pipe(Effect.as(true))),
      );
    };

    const defaultWebUrl = prod
      ? Option.some(new URL(PROD_WEB_URL))
      : Str.startsWith(stage, 'dev')
        ? Option.some(new URL(DEV_WEB_URL))
        : // A preview's web address follows from the API's, so it cannot be told it.
          Option.none<URL>();

    // A preview answers at its own workers.dev address, unknown until deployed and empty while planning.
    const ownUrl: string | undefined = yield* (yield* Cloudflare.Worker.URL).pipe(withWorkerRuntime);
    const apiUrl = prod ? PROD_API_URL : Str.startsWith(stage, 'dev') || ownUrl === undefined ? DEV_API_URL : ownUrl;

    const auth = yield* authConfig({
      baseUrl: new URL(apiUrl),
      webUrl: defaultWebUrl,
    });
    const agent = yield* modelConfig;
    const billing = {
      ...(yield* billingConfig),
      environment: prod ? 'production' : 'development',
    };
    const catalog = yield* catalogConfig;
    const quota = yield* quotaConfig;

    const storage = {
      photoStorage: r2PhotoStorageLayer(photosBucket, images),
      catalogImages: r2CatalogImagesLayer(catalog, catalogBucket),
      offlineCatalog: r2OfflineCatalogLayer(catalogBucket),
    };

    const platform = yield* Layer.build(HttpPlatformWeb);
    const httpPlatform = Context.get(platform, HttpPlatform.HttpPlatform);

    const routes = apiRoutes(billing, true, Option.getOrUndefined(auth.webUrl)?.origin, edgeLimit).pipe(
      Layer.provide(
        Layer.mergeAll(
          servicesLayer({ agent, auth, catalog, quota }, storage, undefined),
          analyticsEngineMobileEventSinkLayer(mobileEvents),
          // A stream the client left keeps saving, and refunding, after the response ends.
          Layer.succeed(KeepProducerAlive, (work) => Cloudflare.waitUntil(work).pipe(withWorkerRuntime)),
        ),
      ),
      Layer.provide(outboundLayer(undefined)),
      Layer.provide(Layer.succeed(Database, db)),
      Layer.provide([Etag.layer, Layer.succeed(HttpPlatform.HttpPlatform, httpPlatform), Path.layer]),
    );

    const handle = yield* HttpRouter.toHttpEffect(routes).pipe(Effect.orDie);

    return {
      fetch: Effect.flatMap(Effect.tracer, (tracer) =>
        Effect.withTracer(
          handle.pipe(
            Effect.catchTag('BadRequest', (error) =>
              Effect.succeed(
                HttpServerResponse.jsonUnsafe(
                  { statusCode: 400, message: error.message, error: 'Bad Request' },
                  { status: 400 },
                ),
              ),
            ),
            Effect.provideService(HttpPlatform.HttpPlatform, httpPlatform),
          ),
          privateTracer(tracer, 1),
        ),
      ),
    };
  }).pipe(
    Effect.provide([
      Cloudflare.Hyperdrive.ConnectBinding,
      Cloudflare.R2.ReadWriteBucketBinding,
      Cloudflare.Images.ImagesBinding,
      Cloudflare.AnalyticsEngine.WriteDatasetBinding,
      Cloudflare.Workers.RateLimitBinding,
      globalThis.__ALCHEMY_RUNTIME__ === true
        ? Layer.empty
        : Effect.serviceOption(Alchemy.Stack).pipe(
            Effect.map((stack) =>
              Option.isSome(stack) && stack.value.stage === 'prod'
                ? Axiom.Telemetry({
                    token: AxiomIngest,
                    traces: AxiomTraces,
                    logs: AxiomLogs,
                    metrics: AxiomMetrics,
                    serviceName: 'gloups-api',
                  })
                : Layer.empty,
            ),
            Layer.unwrap,
          ),
    ]),
    // The stack retains this Worker in production, and that would spread to every resource declared here.
    Effect.provideService(RemovalPolicy, 'destroy'),
  ),
) {}
