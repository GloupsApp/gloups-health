import { BunHttpServer } from '@effect/platform-bun';
import { Effect, Layer, ManagedRuntime } from 'effect';
import { HttpRouter, HttpServer } from 'effect/http';
import { AgentService, type Agent } from './ai/agent.service';
import { AnalysisService } from './analysis/analysis.service';
import { PhotoAnalysisService } from './analysis/photo-analysis.service';
import { PhotoStorageService } from './analysis/photo-storage.service';
import { AuthService } from './auth/auth.service';
import { BatchService } from './batch/batch.service';
import { BillingService } from './billing/billing.service';
import { CatalogService } from './catalog/catalog.service';
import { CatalogImagesService } from './catalog/images.service';
import { ProductMacrosService } from './catalog/macros.service';
import { OfflineCatalogService } from './catalog/offline.service';
import { CoachService } from './coach/coach.service';
import { ConfigService } from './config';
import { DaysService } from './days/days.service';
import { Database, databaseLayer } from './db/database';
import { FavoritesService } from './favorites/favorites.service';
import { HealthService } from './health/health.service';
import { apiRoutes } from './http/routes';
import { IdeasService } from './ideas/ideas.service';
import { MealsService } from './meals/meals.service';
import { AdaptService } from './objective/adapt.service';
import { PlannedService } from './planned/planned.service';
import { ProfileService } from './profile/profile.service';
import { ProgressService } from './progress/progress.service';
import { QuotaService } from './quota/quota.service';
import { ShoppingService } from './shopping/shopping.service';
import { TipsService } from './tips/tips.service';
import { WeekService } from './week/week.service';

interface ServerOptions {
  readonly port?: number;
  readonly hostname?: string;
  readonly agent?: Agent;
}

export function apiLayer(config: ConfigService, options: ServerOptions = {}) {
  const routes = Layer.unwrap(
    Effect.gen(function* () {
      const db = yield* Database;
      const agent =
        options.agent ??
        (yield* Effect.acquireRelease(
          Effect.sync(() => {
            const live = new AgentService(config, db);
            live.initialize();
            return live;
          }),
          (live) => Effect.sync(() => live.close()),
        ));
      const auth = new AuthService(db, config);
      const photoStorage = new PhotoStorageService(config);
      const quota = new QuotaService(db, config);
      const meals = new MealsService(db, agent, quota, photoStorage);
      const adapt = new AdaptService(db);
      const planned = new PlannedService(db, meals);
      const days = new DaysService(db, adapt, planned);
      const analysis = new AnalysisService(db, agent, quota);
      const progress = new ProgressService(db);
      const catalogImages = new CatalogImagesService(db, config);

      return apiRoutes({
        adapt,
        analysis,
        auth,
        batch: new BatchService(agent, days, db, quota),
        billing: new BillingService(db, config),
        catalog: new CatalogService(db, config, photoStorage, new ProductMacrosService(agent), catalogImages),
        catalogImages,
        coach: new CoachService(db, agent, quota, analysis, progress, days, meals),
        days,
        favorites: new FavoritesService(db),
        health: new HealthService(db),
        ideas: new IdeasService(agent, days, db, quota),
        meals,
        offlineCatalog: new OfflineCatalogService(config),
        photoAnalysis: new PhotoAnalysisService(db, agent, quota, photoStorage),
        photoStorage,
        planned,
        profile: new ProfileService(db),
        progress,
        quota,
        shopping: new ShoppingService(db),
        tips: new TipsService(db, agent, days, meals),
        week: new WeekService(agent, days, planned, db, quota),
      });
    }),
  );

  const port = options.port ?? Number(config.get('PORT', '3000'));
  if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error('Invalid PORT');

  return HttpRouter.serve(routes, {
    disableLogger: true,
    disableListenLog: config.get('NODE_ENV') === 'test',
  }).pipe(
    Layer.provideMerge(BunHttpServer.layer({ port, hostname: options.hostname })),
    Layer.provideMerge(databaseLayer(config.getOrThrow('DATABASE_URL'))),
  );
}

export async function startApi(
  config = new ConfigService(),
  options: Omit<ServerOptions, 'hostname'> = {},
) {
  const runtime = ManagedRuntime.make(apiLayer(config, { hostname: '127.0.0.1', ...options }));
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
