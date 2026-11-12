import { BunCrypto, BunHttpServer } from '@effect/platform-bun';
import { ConfigProvider, Effect, Layer, ManagedRuntime, Option, Scope } from 'effect';
import { FetchHttpClient, HttpClient, HttpRouter, HttpServer } from 'effect/http';
import { Agent } from './ai/agent';
import { claudeAgentLayer } from './ai/claude-agent';
import { EventProducerScope } from './ai/sse';
import { AgentAccess } from './account/application/agent-access';
import { Auth } from './account/application/auth';
import { Billing } from './account/application/billing';
import { Profiles } from './account/application/profiles';
import { Quota } from './account/application/quota';
import { identityLayer } from './account/infrastructure/better-auth-identity';
import { profileStoreLayer } from './account/infrastructure/drizzle-profile-store';
import { quotaLedgerLayer } from './account/infrastructure/drizzle-quota-ledger';
import { subscriptionsLayer } from './account/infrastructure/drizzle-subscriptions';
import { accountFilesLayer } from './account/infrastructure/photo-account-files';
import { photoStorageLayer } from './logging/infrastructure/analysis/disk-photo-storage';
import { Catalog } from './catalog/application/catalog';
import { macroWriterLayer } from './catalog/infrastructure/agent-macro-writer';
import { productsLayer } from './catalog/infrastructure/drizzle-products';
import { catalogImagesLayer } from './catalog/infrastructure/disk-catalog-images';
import { productJournalLayer } from './catalog/infrastructure/meals-product-journal';
import { offlineCatalogLayer } from './catalog/infrastructure/disk-offline-catalog';
import { productSourceLayer } from './catalog/infrastructure/open-food-facts-source';
import { Coach } from './coaching/application/coach';
import { coachMindLayer, coachQuestionsLayer } from './coaching/infrastructure/agent-coach-mind';
import { coachThreadsLayer } from './coaching/infrastructure/drizzle-coach-threads';
import { appConfig } from './config';
import { Database, databaseLayer } from './db/database';
import { accountExportLayer } from './account/infrastructure/account-export';
import { Analysis } from './logging/application/analysis';
import { Days } from './logging/application/days';
import { Favorites } from './logging/application/favorites';
import { Meals } from './logging/application/meals';
import { mealEstimatorLayer } from './logging/infrastructure/agent-meal-estimator';
import {
  estimatedMealsLayer,
  estimationCacheLayer,
  estimationWriterLayer,
  personalContextsLayer,
} from './logging/infrastructure/analysis/estimation-adapters';
import { mealRecordsLayer } from './logging/infrastructure/drizzle-meal-records';
import { mealAllowanceLayer, mealPhotosLayer } from './logging/infrastructure/meal-neighbours';
import { dayNeighboursLayer } from './logging/infrastructure/context-day-neighbours';
import { dayRecordsLayer } from './logging/infrastructure/drizzle-day-records';
import { favoriteStoreLayer } from './logging/infrastructure/drizzle-favorite-store';
import { apiRoutes } from './http/routes';
import { mobileEventSinkLayer } from './observability/mobile-events';
import { runtimeMetricsLayer } from './observability/runtime-metrics';
import { telemetryLayer } from './observability/telemetry';
import { Batches } from './planning/application/batches';
import { Ideas } from './planning/application/ideas';
import { Planning } from './planning/application/planning';
import { Shopping } from './planning/application/shopping';
import { WeekPlans } from './planning/application/week-plans';
import { batchWriterLayer } from './planning/infrastructure/agent-batch-writer';
import { ideaWriterLayer } from './planning/infrastructure/agent-idea-writer';
import { weekWriterLayer } from './planning/infrastructure/agent-week-writer';
import { cookingContextLayer } from './planning/infrastructure/days-cooking-context';
import { batchSessionsLayer } from './planning/infrastructure/drizzle-batch-sessions';
import { plannedMealsLayer } from './planning/infrastructure/drizzle-planned-meals';
import { shoppingItemsLayer } from './planning/infrastructure/drizzle-shopping-items';
import { pantryLayer } from './planning/infrastructure/kitchen-pantry';
import { mealJournalLayer } from './planning/infrastructure/meals-journal';
import { coachAllowanceLayer } from './planning/infrastructure/quota-coach-allowance';
import { Health } from './progress/application/health';
import { Objective } from './progress/application/objective';
import { ProgressReports } from './progress/application/progress-reports';
import { budgetReviewsLayer } from './progress/infrastructure/drizzle-budget-reviews';
import { progressRecordsLayer } from './progress/infrastructure/drizzle-progress-records';
import { weightHistoryLayer } from './progress/infrastructure/drizzle-weight-history';
import { Tips } from './coaching/application/tips';
import { tipJournalLayer, tipWriterLayer } from './coaching/infrastructure/tip-adapters';

interface ServerOptions {
  readonly port?: number;
  readonly hostname?: string;
  readonly agent?: Agent['Service'];
  /** Answers in place of the outside services. */
  readonly fetch?: typeof globalThis.fetch;
}

/** Every call out of the API. Whoever answers has no use for our trace ids. */
function outboundLayer(fetch: typeof globalThis.fetch | undefined) {
  return FetchHttpClient.layer.pipe(
    Layer.provide(
      Layer.merge(
        Layer.succeed(HttpClient.TracerPropagationEnabled, false),
        fetch === undefined ? Layer.empty : Layer.succeed(FetchHttpClient.Fetch, fetch),
      ),
    ),
  );
}

/** Everything the routes need, each part stated once and built once. */
function servicesLayer(config: Effect.Success<ReturnType<typeof appConfig.parse>>, agent: Agent['Service'] | undefined) {
  const foundations = Layer.mergeAll(
    agent === undefined ? claudeAgentLayer(config.agent) : Layer.succeed(Agent, agent),
    Layer.effect(EventProducerScope, Effect.service(Scope.Scope)),
    BunCrypto.layerDigest,
    BunCrypto.layerSecureRandom,
    photoStorageLayer(config.photoDirectory),
    catalogImagesLayer(config.catalog),
    offlineCatalogLayer(config.catalog.directory),
    accountExportLayer,
  );

  const account = Layer.mergeAll(AgentAccess.layer, Auth.layer, Billing.layer, Profiles.layer, Quota.layer(config.quota)).pipe(
    Layer.provide(
      Layer.mergeAll(
        accountFilesLayer,
        identityLayer(config.auth),
        profileStoreLayer,
        quotaLedgerLayer,
        subscriptionsLayer,
      ),
    ),
  );

  const journal = Layer.mergeAll(
    Meals.layer.pipe(
      Layer.provide(Layer.mergeAll(mealAllowanceLayer, mealEstimatorLayer, mealPhotosLayer, mealRecordsLayer)),
    ),
    Analysis.layer.pipe(
      Layer.provide(
        Layer.mergeAll(
          estimatedMealsLayer,
          estimationCacheLayer,
          estimationWriterLayer,
          mealAllowanceLayer,
          mealRecordsLayer,
          personalContextsLayer,
        ),
      ),
    ),
    Favorites.layer.pipe(Layer.provide(favoriteStoreLayer)),
  );

  const progress = Layer.mergeAll(
    Objective.layer.pipe(Layer.provide(budgetReviewsLayer)),
    Layer.merge(Health.layer, ProgressReports.layer).pipe(
      Layer.provide(Layer.merge(weightHistoryLayer, progressRecordsLayer)),
    ),
  );

  const plans = Layer.merge(Planning.layer, Shopping.layer).pipe(
    Layer.provide(Layer.mergeAll(plannedMealsLayer, mealJournalLayer, shoppingItemsLayer, pantryLayer)),
  );

  const days = Days.layer.pipe(Layer.provide(Layer.merge(dayRecordsLayer, dayNeighboursLayer)));

  const cooking = Layer.mergeAll(Batches.layer, Ideas.layer, WeekPlans.layer).pipe(
    Layer.provide(
      Layer.mergeAll(
        batchSessionsLayer,
        batchWriterLayer,
        ideaWriterLayer,
        weekWriterLayer,
        coachAllowanceLayer,
        cookingContextLayer,
        pantryLayer,
        plannedMealsLayer,
        shoppingItemsLayer,
      ),
    ),
  );

  const catalog = Catalog.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        macroWriterLayer,
        productJournalLayer,
        productSourceLayer(config.catalog),
        productsLayer,
      ),
    ),
  );

  const coaching = Layer.mergeAll(
    Tips.layer.pipe(Layer.provide(Layer.merge(tipJournalLayer, tipWriterLayer))),
    Coach.layer.pipe(
      Layer.provide(Layer.merge(coachMindLayer, coachQuestionsLayer)),
      Layer.provideMerge(coachThreadsLayer),
    ),
  );

  return Layer.mergeAll(coaching, cooking, catalog).pipe(
    Layer.provideMerge(days),
    Layer.provideMerge(plans),
    Layer.provideMerge(progress),
    Layer.provideMerge(journal),
    Layer.provideMerge(account),
    Layer.provideMerge(foundations),
  );
}

export function apiLayer(options: ServerOptions = {}, provider = ConfigProvider.fromEnv()) {
  return Layer.unwrap(
    Effect.gen(function* () {
      const config = yield* appConfig.parse(provider);
      const testing = config.billing.environment === 'test';
      const routes = apiRoutes(
        config.billing,
        !testing,
        Option.getOrUndefined(config.auth.webUrl)?.origin,
      ).pipe(
        Layer.provide(Layer.merge(servicesLayer(config, options.agent), mobileEventSinkLayer(config.telemetry))),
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
