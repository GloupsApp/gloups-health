import * as Axiom from '@alchemy.run/axiom';
import * as Cloudflare from '@alchemy.run/cloudflare';
import * as Drizzle from '@alchemy.run/drizzle/Postgres';
import * as Alchemy from 'alchemy';
import { Config, Context, Effect, FileSystem, Layer, Option, Path, Schema } from 'effect';
import { Etag, HttpPlatform, HttpRouter, HttpServerResponse } from 'effect/http';
import { r2CatalogImagesLayer } from './catalog/infrastructure/r2-catalog-images';
import { r2OfflineCatalogLayer } from './catalog/infrastructure/r2-offline-catalog';
import {
  AUTH_SECRET_MIN_LENGTH,
  type AuthConfig,
  billingConfig,
  catalogConfig,
  listConfig,
  modelConfig,
  optionalSecretConfig,
  positiveIntConfig,
  quotaConfig,
} from './config';
import { Database } from './db/database';
import { relations } from './db/relations';
import { apiRoutes } from './http/routes';
import {
  AxiomIngest,
  AxiomLogs,
  AxiomMetrics,
  AxiomTraces,
  CatalogBucket,
  Hyperdrive,
  MobileEvents,
  PhotosBucket,
} from './infra/resources';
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

const authSecretConfig = Config.schema(
  Schema.RedactedFromValue(Schema.String.check(Schema.isMinLength(AUTH_SECRET_MIN_LENGTH))),
  'BETTER_AUTH_SECRET',
);

/**
 * Gloups HTTP API deployed as an Effect-native Cloudflare Worker.
 *
 * Infrastructure bindings (Neon EU Postgres via Hyperdrive, EU R2 buckets for
 * meal photos and catalog assets, Cloudflare Images for thumbnail resizing,
 * Analytics Engine for anonymous mobile events, and Axiom OpenTelemetry traces,
 * logs, and metrics filtered through privateTracer) are declared in the
 * Construction phase so deploy and runtime share one type-checked program.
 */
export default class Api extends Cloudflare.Worker<Api>()(
  'GloupsApi',
  Alchemy.Stack.useSync(({ stage }) => ({
    main: import.meta.url,
    compatibility: {
      flags: ['nodejs_compat'],
      date: '2026-08-31',
    },
    placement: {
      mode: 'targeted' as const,
      region: 'aws:eu-central-1',
    },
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

    const configuredBaseUrl = yield* Config.option(Config.URL('BETTER_AUTH_URL'));
    const baseUrl = Option.getOrElse(configuredBaseUrl, () => new URL(prod ? PROD_API_URL : DEV_API_URL));

    const configuredWebUrl = yield* Config.option(Config.URL('GLOUPS_WEB_URL'));
    const webUrl = Option.isSome(configuredWebUrl)
      ? configuredWebUrl
      : prod
        ? Option.some(new URL(PROD_WEB_URL))
        : stage.startsWith('dev')
          ? Option.some(new URL(DEV_WEB_URL))
          : Option.none<URL>();

    const auth: AuthConfig = {
      secret: yield* authSecretConfig,
      baseUrl,
      sessionTtlDays: yield* positiveIntConfig('SESSION_TTL_DAYS', 60),
      googleClientIds: yield* listConfig('GOOGLE_CLIENT_IDS'),
      appleAudiences: yield* listConfig('APPLE_AUDIENCES'),
      googleClientSecret: yield* optionalSecretConfig('GOOGLE_CLIENT_SECRET'),
      appleWeb: {
        serviceId: yield* Config.String('APPLE_WEB_SERVICE_ID').pipe(Config.withDefault('')),
        teamId: yield* Config.String('APPLE_TEAM_ID').pipe(Config.withDefault('')),
        keyId: yield* Config.String('APPLE_KEY_ID').pipe(Config.withDefault('')),
        privateKey: yield* optionalSecretConfig('APPLE_PRIVATE_KEY'),
      },
      webUrl,
    };

    const agent = yield* modelConfig;
    const billing = yield* billingConfig;
    const catalog = yield* catalogConfig;
    const quota = yield* quotaConfig;

    const storage = {
      photoStorage: r2PhotoStorageLayer(photosBucket, images),
      catalogImages: r2CatalogImagesLayer(catalog, catalogBucket),
      offlineCatalog: r2OfflineCatalogLayer(catalogBucket),
    };

    const httpPlatform = Context.get(yield* Layer.build(HttpPlatformWeb), HttpPlatform.HttpPlatform);

    const routes = apiRoutes(billing, true, Option.getOrUndefined(auth.webUrl)?.origin).pipe(
      Layer.provide(
        Layer.merge(
          servicesLayer({ agent, auth, catalog, quota }, storage),
          analyticsEngineMobileEventSinkLayer(mobileEvents),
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
      globalThis.__ALCHEMY_RUNTIME__
        ? Layer.empty
        : Layer.unwrap(
            Effect.serviceOption(Alchemy.Stack).pipe(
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
            ),
          ),
    ]),
  ),
) {}
