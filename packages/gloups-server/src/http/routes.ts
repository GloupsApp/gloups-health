import { Effect, Layer, type Scope } from 'effect';
import { HttpRouter, HttpServerError, HttpServerResponse } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import type { Objective } from '../progress/application/objective';
import { registerObjectiveRoutes } from '../progress/http/objective.routes';
import type { Analysis } from '../logging/application/analysis';
import { registerAnalysisRoutes, type AnalysisService } from '../logging/http/analysis.routes';
import { registerPhotoAnalysisRoutes } from '../logging/http/photo.routes';
import type { PhotoStorageService } from '../logging/infrastructure/analysis/photo-storage.service';
import type { Auth } from '../account/application/auth';
import { authenticator, registerAuthRoutes } from '../account/http/auth.routes';
import type { Batches } from '../planning/application/batches';
import { registerBatchRoutes } from '../planning/http/batch.routes';
import type { Billing } from '../account/application/billing';
import type { BillingConfig } from '../config';
import { registerBillingRoutes } from '../account/http/billing.routes';
import type { Catalog } from '../catalog/application/catalog';
import { registerCatalogRoutes } from '../catalog/http/catalog.routes';
import type { CatalogImagesService } from '../catalog/infrastructure/images.service';
import type { OfflineCatalogService } from '../catalog/infrastructure/offline.service';
import type { Coach } from '../coaching/application/coach';
import { registerCoachRoutes } from '../coaching/http/coach.routes';
import type { Days } from '../logging/application/days';
import { registerDaysRoutes } from '../logging/http/days.routes';
import type { Favorites } from '../logging/application/favorites';
import { favoritesRoutes } from '../logging/http/favorites.routes';
import type { Health } from '../progress/application/health';
import { registerHealthRoutes } from '../progress/http/health.routes';
import type { Ideas } from '../planning/application/ideas';
import { registerIdeasRoutes } from '../planning/http/ideas.routes';
import type { MealsService } from '../logging/http/meals';
import { registerMealsRoutes } from '../logging/http/meals.routes';
import type { Planning } from '../planning/application/planning';
import { registerPlanningRoutes } from '../planning/http/planning.routes';
import { registerPrivacyRoutes } from '../privacy.routes';
import type { Profiles } from '../account/application/profiles';
import type { Database } from '../db/database';
import { registerProfileRoutes } from '../account/http/profile.routes';
import type { ProgressReports } from '../progress/application/progress-reports';
import { registerProgressRoutes } from '../progress/http/progress.routes';
import type { QuotaService } from '../account/http/quota';
import type { Shopping } from '../planning/application/shopping';
import { registerShoppingRoutes } from '../planning/http/shopping.routes';
import type { Tips } from '../coaching/application/tips';
import { registerTipsRoutes } from '../coaching/http/tips.routes';
import type { WeekPlans } from '../planning/application/week-plans';
import { registerWeekRoutes } from '../planning/http/week.routes';
import { GloupsApi } from './api';
import { middlewareLayer } from './middleware';
import { RateLimiter } from './rate-limit';
import { routeRegistrar } from './router';

export interface ApiServices {
  readonly adapt: Objective['Service'];
  readonly analysis: AnalysisService;
  readonly auth: Auth['Service'];
  readonly batch: Batches['Service'];
  readonly billing: Billing['Service'];
  readonly billingConfig: BillingConfig;
  readonly catalog: Catalog['Service'];
  readonly catalogImages: CatalogImagesService;
  readonly coach: Coach['Service'];
  readonly days: Days['Service'];
  readonly favorites: Favorites['Service'];
  readonly health: Health['Service'];
  readonly ideas: Ideas['Service'];
  readonly meals: MealsService;
  readonly offlineCatalog: OfflineCatalogService;
  readonly photoAnalysis: Analysis['Service'];
  readonly photoStorage: PhotoStorageService;
  readonly planned: Planning['Service'];
  readonly profile: Profiles['Service'];
  readonly db: Database;
  readonly progress: ProgressReports['Service'];
  readonly quota: QuotaService;
  readonly shopping: Shopping['Service'];
  readonly tips: Tips['Service'];
  readonly week: WeekPlans['Service'];
}

export function apiRoutes(
  services: ApiServices,
  producerScope: Scope.Scope,
  throttleRequests: boolean,
) {
  const auth = authenticator(services.auth);
  const limiter = throttleRequests ? new RateLimiter() : undefined;
  const { registrar, routes } = routeRegistrar(auth, producerScope, limiter);
  registerAnalysisRoutes(registrar, services.analysis);
  registerAuthRoutes(registrar, services.auth);
  registerBatchRoutes(registrar, services.batch);
  registerBillingRoutes(registrar, services.billing, services.billingConfig);
  registerCatalogRoutes(registrar, services.catalog, services.offlineCatalog, services.catalogImages);
  registerCoachRoutes(registrar, services.coach, services.quota);
  registerDaysRoutes(registrar, services.days);
  registerHealthRoutes(registrar, services.health);
  registerIdeasRoutes(registrar, services.ideas);
  registerMealsRoutes(registrar, services.meals, services.photoStorage);
  registerObjectiveRoutes(registrar, services.adapt);
  registerPhotoAnalysisRoutes(registrar, services.photoAnalysis);
  registerPlanningRoutes(registrar, services.planned);
  registerPrivacyRoutes(registrar);
  registerProfileRoutes(registrar, services.profile, services.quota, services.db);
  registerProgressRoutes(registrar, services.progress);
  registerShoppingRoutes(registrar, services.shopping);
  registerTipsRoutes(registrar, services.tips);
  registerWeekRoutes(registrar, services.week);
  const api = HttpApiBuilder.layer(GloupsApi).pipe(
    Layer.provide(favoritesRoutes(services.favorites)),
    Layer.provide(middlewareLayer(auth, producerScope, limiter)),
  );
  return Layer.mergeAll(
    api,
    HttpRouter.addAll(routes),
    HttpRouter.middleware(
      (handle) =>
        handle.pipe(
          Effect.catch((error) => {
            if (
              !(error instanceof HttpServerError.HttpServerError) ||
              !(error.reason instanceof HttpServerError.RouteNotFound)
            )
              return Effect.fail(error);
            const { method, url } = error.reason.request;
            const path = new URL(url, 'http://localhost').pathname;
            return Effect.succeed(
              HttpServerResponse.jsonUnsafe(
                {
                  statusCode: 404,
                  message: `Cannot ${method} ${path}`,
                  error: 'Not Found',
                },
                { status: 404 },
              ),
            );
          }),
        ),
      { global: true },
    ),
  );
}
