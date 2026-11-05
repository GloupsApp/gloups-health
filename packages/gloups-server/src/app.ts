import { BunHttpServer } from '@effect/platform-bun';
import { ConfigProvider, Effect, Layer, ManagedRuntime, Scope } from 'effect';
import { HttpRouter, HttpServer } from 'effect/http';
import type { Agent } from './ai/agent';
import { makeOpenCodeAgent } from './ai/opencode-agent';
import { Auth } from './account/application/auth';
import { Billing } from './account/application/billing';
import { Profiles } from './account/application/profiles';
import { Quota } from './account/application/quota';
import { quotaService } from './account/http/quota';
import { accountsLayer } from './account/infrastructure/drizzle-accounts';
import { profileStoreLayer } from './account/infrastructure/drizzle-profile-store';
import { quotaLedgerLayer } from './account/infrastructure/drizzle-quota-ledger';
import { subscriptionsLayer } from './account/infrastructure/drizzle-subscriptions';
import { credentialsLayer } from './account/infrastructure/node-credentials';
import { accountFilesLayer } from './account/infrastructure/photo-account-files';
import { PhotoStorageService } from './logging/infrastructure/analysis/photo-storage.service';
import { Catalog } from './catalog/application/catalog';
import { macroWriterLayer } from './catalog/infrastructure/agent-macro-writer';
import { productsLayer } from './catalog/infrastructure/drizzle-products';
import { CatalogImagesService } from './catalog/infrastructure/images.service';
import { productJournalLayer } from './catalog/infrastructure/meals-product-journal';
import { OfflineCatalogService } from './catalog/infrastructure/offline.service';
import { productSourceLayer } from './catalog/infrastructure/open-food-facts-source';
import { Coach } from './coaching/application/coach';
import { coachMindLayer, coachQuestionsLayer } from './coaching/infrastructure/agent-coach-mind';
import { coachThreadsLayer } from './coaching/infrastructure/drizzle-coach-threads';
import { appConfig } from './config';
import { Database, databaseLayer } from './db/database';
import { Analysis } from './logging/application/analysis';
import { Days } from './logging/application/days';
import { Favorites } from './logging/application/favorites';
import { Meals } from './logging/application/meals';
import { analysisService } from './logging/http/analysis.routes';
import { mealsService } from './logging/http/meals';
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
  readonly agent?: Agent;
}

export function apiLayer(options: ServerOptions = {}, provider = ConfigProvider.fromEnv()) {
  return Layer.unwrap(
    Effect.gen(function* () {
      const config = yield* appConfig.parse(provider);
      const testing = config.billing.environment === 'test';
      const routes = Layer.unwrap(
        Effect.gen(function* () {
          const db = yield* Database;
          const producerScope = yield* Scope.Scope;
          const agent = options.agent ?? makeOpenCodeAgent(config.agent, db);
          const photoStorage = new PhotoStorageService(config.photoDirectory);
          const account = yield* Effect.all({
            auth: Effect.service(Auth),
            billing: Effect.service(Billing),
            profile: Effect.service(Profiles),
            quota: Effect.service(Quota),
          }).pipe(
            Effect.provide(
              Layer.mergeAll(
                Auth.layer(config.auth),
                Billing.layer,
                Profiles.layer,
                Quota.layer(config.quota),
              ).pipe(
                Layer.provide(
                  Layer.mergeAll(
                    accountFilesLayer(photoStorage),
                    accountsLayer,
                    profileStoreLayer,
                    credentialsLayer(config.auth),
                    quotaLedgerLayer,
                    subscriptionsLayer,
                  ),
                ),
                Layer.provide(Layer.succeed(Database, db)),
              ),
            ),
          );
          const quota = quotaService(account.quota);
          const meals = mealsService(
            yield* Effect.service(Meals).pipe(
              Effect.provide(
                Meals.layer.pipe(
                  Layer.provide(
                    Layer.mergeAll(
                      mealAllowanceLayer(quota),
                      mealEstimatorLayer(agent),
                      mealPhotosLayer(photoStorage),
                      mealRecordsLayer,
                    ),
                  ),
                  Layer.provide(Layer.succeed(Database, db)),
                ),
              ),
            ),
          );
          const favorites = yield* Effect.service(Favorites).pipe(
            Effect.provide(
              Favorites.layer.pipe(
                Layer.provide(favoriteStoreLayer),
                Layer.provide(Layer.succeed(Database, db)),
              ),
            ),
          );
          const adapt = yield* Effect.service(Objective).pipe(
            Effect.provide(
              Objective.layer.pipe(
                Layer.provide(budgetReviewsLayer),
                Layer.provide(Layer.succeed(Database, db)),
              ),
            ),
          );
          const { planned, shopping } = yield* Effect.all({
            planned: Effect.service(Planning),
            shopping: Effect.service(Shopping),
          }).pipe(
            Effect.provide(
              Layer.merge(Planning.layer, Shopping.layer).pipe(
                Layer.provide(
                  Layer.mergeAll(
                    plannedMealsLayer,
                    mealJournalLayer(meals),
                    shoppingItemsLayer,
                    pantryLayer,
                  ),
                ),
                Layer.provide(Layer.succeed(Database, db)),
              ),
            ),
          );
          const days = yield* Effect.service(Days).pipe(
            Effect.provide(
              Days.layer.pipe(
                Layer.provide(Layer.merge(dayRecordsLayer, dayNeighboursLayer(adapt, planned))),
                Layer.provide(Layer.succeed(Database, db)),
              ),
            ),
          );
          const tips = yield* Effect.service(Tips).pipe(
            Effect.provide(
              Tips.layer.pipe(
                Layer.provide(Layer.merge(tipJournalLayer(days, meals), tipWriterLayer(agent))),
                Layer.provide(Layer.succeed(Database, db)),
              ),
            ),
          );
          const { batch, ideas, week } = yield* Effect.all({
            batch: Effect.service(Batches),
            ideas: Effect.service(Ideas),
            week: Effect.service(WeekPlans),
          }).pipe(
            Effect.provide(
              Layer.mergeAll(Batches.layer, Ideas.layer, WeekPlans.layer).pipe(
                Layer.provide(
                  Layer.mergeAll(
                    batchSessionsLayer,
                    batchWriterLayer(agent),
                    ideaWriterLayer(agent),
                    weekWriterLayer(agent),
                    coachAllowanceLayer(quota),
                    cookingContextLayer(days),
                    pantryLayer,
                    plannedMealsLayer,
                    shoppingItemsLayer,
                  ),
                ),
                Layer.provide(Layer.succeed(Database, db)),
              ),
            ),
          );
          const photoAnalysis = yield* Effect.service(Analysis).pipe(
            Effect.provide(
              Analysis.layer.pipe(
                Layer.provide(
                  Layer.mergeAll(
                    estimatedMealsLayer(photoStorage),
                    estimationCacheLayer,
                    estimationWriterLayer(agent),
                    mealAllowanceLayer(quota),
                    mealRecordsLayer,
                    personalContextsLayer,
                  ),
                ),
                Layer.provide(Layer.succeed(Database, db)),
              ),
            ),
          );
          const analysis = analysisService(photoAnalysis);
          const { health, progress } = yield* Effect.all({
            health: Effect.service(Health),
            progress: Effect.service(ProgressReports),
          }).pipe(
            Effect.provide(
              Layer.merge(Health.layer, ProgressReports.layer).pipe(
                Layer.provide(Layer.merge(weightHistoryLayer, progressRecordsLayer)),
                Layer.provide(Layer.succeed(Database, db)),
              ),
            ),
          );
          const catalogImages = new CatalogImagesService(db, config.catalog, producerScope);
          const catalog = yield* Effect.service(Catalog).pipe(
            Effect.provide(
              Catalog.layer.pipe(
                Layer.provide(
                  Layer.mergeAll(
                    macroWriterLayer(agent),
                    productJournalLayer(photoStorage, catalogImages),
                    productSourceLayer(config.catalog),
                    productsLayer,
                  ),
                ),
                Layer.provide(Layer.succeed(Database, db)),
              ),
            ),
          );

          const coach = yield* Effect.service(Coach).pipe(
            Effect.provide(
              Coach.layer.pipe(
                Layer.provide(
                  Layer.mergeAll(
                    coachMindLayer(agent, analysis, progress, days, meals),
                    coachQuestionsLayer(quota),
                  ),
                ),
                Layer.provideMerge(coachThreadsLayer),
                Layer.provide(Layer.succeed(Database, db)),
              ),
            ),
          );

          return apiRoutes(
            {
              adapt,
              analysis,
              auth: account.auth,
              batch,
              billing: account.billing,
              billingConfig: config.billing,
              catalog,
              catalogImages,
              coach,
              days,
              favorites,
              health,
              ideas,
              meals,
              offlineCatalog: new OfflineCatalogService(config.catalog.directory),
              photoAnalysis,
              photoStorage,
              planned,
              profile: account.profile,
              db,
              progress,
              quota,
              shopping,
              tips,
              week,
            },
            producerScope,
            !testing,
          );
        }),
      );

      const port = options.port ?? config.port;
      return HttpRouter.serve(routes, {
        disableLogger: true,
        disableListenLog: testing,
      }).pipe(
        Layer.provideMerge(BunHttpServer.layer({ port, hostname: options.hostname })),
        Layer.provideMerge(databaseLayer(config.databaseUrl)),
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
