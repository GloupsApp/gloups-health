import { Effect, Layer, Scope } from 'effect';
import { dual } from 'effect/Function';
import { Digest, SecureRandom } from 'effect/crypto';
import { FetchHttpClient, HttpClient } from 'effect/http';
import { Agent } from './ai/agent';
import { claudeAgentLayer } from './ai/claude-agent';
import { EventProducerScope } from './ai/sse';
import { AgentAccess } from './account/application/agent-access';
import { Auth } from './account/application/auth';
import { Billing } from './account/application/billing';
import { Profiles } from './account/application/profiles';
import { Quota } from './account/application/quota';
import { accountExportLayer } from './account/infrastructure/account-export';
import { identityLayer } from './account/infrastructure/better-auth-identity';
import { profileStoreLayer } from './account/infrastructure/drizzle-profile-store';
import { quotaLedgerLayer } from './account/infrastructure/drizzle-quota-ledger';
import { subscriptionsLayer } from './account/infrastructure/drizzle-subscriptions';
import { accountFilesLayer } from './account/infrastructure/photo-account-files';
import { Catalog } from './catalog/application/catalog';
import type { CatalogImages } from './catalog/application/catalog-images';
import type { OfflineCatalog } from './catalog/application/offline-catalog';
import { macroWriterLayer } from './catalog/infrastructure/agent-macro-writer';
import { productsLayer } from './catalog/infrastructure/drizzle-products';
import { productJournalLayer } from './catalog/infrastructure/meals-product-journal';
import { productSourceLayer } from './catalog/infrastructure/open-food-facts-source';
import { Coach } from './coaching/application/coach';
import { Tips } from './coaching/application/tips';
import { coachMindLayer, coachQuestionsLayer } from './coaching/infrastructure/agent-coach-mind';
import { coachThreadsLayer } from './coaching/infrastructure/drizzle-coach-threads';
import { tipJournalLayer, tipWriterLayer } from './coaching/infrastructure/tip-adapters';
import type { AuthConfig, CatalogConfig, ModelConfig, QuotaConfig } from './config';
import type { Database } from './db/database';
import { Analysis } from './logging/application/analysis';
import { Days } from './logging/application/days';
import { Favorites } from './logging/application/favorites';
import { Meals } from './logging/application/meals';
import type { PhotoStorage } from './logging/application/photo-storage';
import { mealEstimatorLayer } from './logging/infrastructure/agent-meal-estimator';
import {
  estimatedMealsLayer,
  estimationCacheLayer,
  estimationWriterLayer,
  personalContextsLayer,
} from './logging/infrastructure/analysis/estimation-adapters';
import { dayNeighboursLayer } from './logging/infrastructure/context-day-neighbours';
import { dayRecordsLayer } from './logging/infrastructure/drizzle-day-records';
import { favoriteStoreLayer } from './logging/infrastructure/drizzle-favorite-store';
import { mealRecordsLayer } from './logging/infrastructure/drizzle-meal-records';
import { mealAllowanceLayer, mealPhotosLayer } from './logging/infrastructure/meal-neighbours';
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

export interface ServicesConfig {
  readonly agent: ModelConfig;
  readonly auth: AuthConfig;
  readonly catalog: CatalogConfig;
  readonly quota: QuotaConfig;
}

export interface StorageLayers<R = never> {
  readonly photoStorage: Layer.Layer<PhotoStorage, never, R>;
  readonly catalogImages: Layer.Layer<CatalogImages, never, Database | HttpClient.HttpClient | R>;
  readonly offlineCatalog: Layer.Layer<OfflineCatalog, never, R>;
}

/** Every call out of the API. Whoever answers has no use for our trace ids. */
export function outboundLayer(fetch: typeof globalThis.fetch | undefined) {
  return FetchHttpClient.layer.pipe(
    Layer.provide(
      Layer.merge(
        Layer.succeed(HttpClient.TracerPropagationEnabled, false),
        fetch === undefined ? Layer.empty : Layer.succeed(FetchHttpClient.Fetch, fetch),
      ),
    ),
  );
}

type Services<R> = ReturnType<typeof buildServices<R>>;

/**
 * Everything the routes need, runtime-agnostic so both Bun and Cloudflare
 * Workers share it. Without an agent, the configured model answers.
 */
export const servicesLayer: {
  <R = never>(storage: StorageLayers<R>, agent: Agent['Service'] | undefined): (config: ServicesConfig) => Services<R>;
  <R = never>(config: ServicesConfig, storage: StorageLayers<R>, agent: Agent['Service'] | undefined): Services<R>;
} = dual(3, buildServices);

function buildServices<R = never>(config: ServicesConfig, storage: StorageLayers<R>, agent: Agent['Service'] | undefined) {
  const foundations = Layer.mergeAll(
    agent === undefined ? claudeAgentLayer(config.agent) : Layer.succeed(Agent, agent),
    Scope.Scope.pipe(Effect.service, Layer.effect(EventProducerScope)),
    Digest.layerWebCrypto,
    SecureRandom.layerWebCrypto,
    storage.photoStorage,
    storage.catalogImages,
    storage.offlineCatalog,
    accountExportLayer,
  );

  const account = Layer.mergeAll(
    AgentAccess.layer,
    Auth.layer,
    Billing.layer,
    Profiles.layer,
    Quota.layer(config.quota),
  ).pipe(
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
