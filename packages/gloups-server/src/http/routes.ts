import { Effect, Layer, type Scope } from 'effect';
import { HttpRouter, HttpServerError, HttpServerResponse } from 'effect/http';
import type { AdaptService } from '../objective/adapt.service';
import { registerObjectiveRoutes } from '../objective/objective.routes';
import { registerAnalysisRoutes } from '../analysis/analysis.routes';
import type { AnalysisService } from '../analysis/analysis.service';
import { registerPhotoAnalysisRoutes } from '../analysis/photo.routes';
import type { PhotoAnalysisService } from '../analysis/photo-analysis.service';
import type { PhotoStorageService } from '../analysis/photo-storage.service';
import { registerAuthRoutes } from '../auth/auth.routes';
import type { AuthService } from '../auth/auth.service';
import { registerBatchRoutes } from '../batch/batch.routes';
import type { BatchService } from '../batch/batch.service';
import { registerBillingRoutes } from '../billing/billing.routes';
import type { BillingService } from '../billing/billing.service';
import { registerCatalogRoutes } from '../catalog/catalog.routes';
import type { CatalogService } from '../catalog/catalog.service';
import type { CatalogImagesService } from '../catalog/images.service';
import type { OfflineCatalogService } from '../catalog/offline.service';
import { registerCoachRoutes } from '../coach/coach.routes';
import type { CoachService } from '../coach/coach.service';
import { registerDaysRoutes } from '../days/days.routes';
import type { DaysService } from '../days/days.service';
import { favoritesApiLive } from '../../api/Layers/FavoritesApiLive';
import { FavoritesRepositoryLive } from '../../persistence/Layers/FavoritesRepositoryLive';
import { registerHealthRoutes } from '../health/health.routes';
import type { HealthService } from '../health/health.service';
import { registerIdeasRoutes } from '../ideas/ideas.routes';
import type { IdeasService } from '../ideas/ideas.service';
import { registerMealsRoutes } from '../meals/meals.routes';
import type { MealsService } from '../meals/meals.service';
import { registerPlannedRoutes } from '../planned/planned.routes';
import type { PlannedService } from '../planned/planned.service';
import { registerPrivacyRoutes } from '../privacy.routes';
import { registerProfileRoutes } from '../profile/profile.routes';
import type { ProfileService } from '../profile/profile.service';
import { registerProgressRoutes } from '../progress/progress.routes';
import type { ProgressService } from '../progress/progress.service';
import type { QuotaService } from '../quota/quota.service';
import { registerShoppingRoutes } from '../shopping/shopping.routes';
import type { ShoppingService } from '../shopping/shopping.service';
import { registerTipsRoutes } from '../tips/tips.routes';
import type { TipsService } from '../tips/tips.service';
import { registerWeekRoutes } from '../week/week.routes';
import type { WeekService } from '../week/week.service';
import { routeRegistrar } from './router';

export interface ApiServices {
  readonly adapt: AdaptService;
  readonly analysis: AnalysisService;
  readonly auth: AuthService;
  readonly batch: BatchService;
  readonly billing: BillingService;
  readonly catalog: CatalogService;
  readonly catalogImages: CatalogImagesService;
  readonly coach: CoachService;
  readonly days: DaysService;
  readonly health: HealthService;
  readonly ideas: IdeasService;
  readonly meals: MealsService;
  readonly offlineCatalog: OfflineCatalogService;
  readonly photoAnalysis: PhotoAnalysisService;
  readonly photoStorage: PhotoStorageService;
  readonly planned: PlannedService;
  readonly profile: ProfileService;
  readonly progress: ProgressService;
  readonly quota: QuotaService;
  readonly shopping: ShoppingService;
  readonly tips: TipsService;
  readonly week: WeekService;
}

export function apiRoutes(
  services: ApiServices,
  producerScope: Scope.Scope,
  throttleRequests: boolean,
) {
  const { registrar, routes, withAuthenticatedRequest } = routeRegistrar(
    services.auth,
    producerScope,
    throttleRequests,
  );
  registerAnalysisRoutes(registrar, services.analysis);
  registerAuthRoutes(registrar, services.auth);
  registerBatchRoutes(registrar, services.batch);
  registerBillingRoutes(registrar, services.billing);
  registerCatalogRoutes(registrar, services.catalog, services.offlineCatalog, services.catalogImages);
  registerCoachRoutes(registrar, services.coach, services.quota);
  registerDaysRoutes(registrar, services.days);
  registerHealthRoutes(registrar, services.health);
  registerIdeasRoutes(registrar, services.ideas);
  registerMealsRoutes(registrar, services.meals, services.photoStorage);
  registerObjectiveRoutes(registrar, services.adapt);
  registerPhotoAnalysisRoutes(registrar, services.photoAnalysis);
  registerPlannedRoutes(registrar, services.planned);
  registerPrivacyRoutes(registrar);
  registerProfileRoutes(registrar, services.profile, services.quota, services.photoStorage);
  registerProgressRoutes(registrar, services.progress);
  registerShoppingRoutes(registrar, services.shopping);
  registerTipsRoutes(registrar, services.tips);
  registerWeekRoutes(registrar, services.week);
  return Layer.mergeAll(
    HttpRouter.addAll(routes),
    favoritesApiLive(withAuthenticatedRequest).pipe(Layer.provide(FavoritesRepositoryLive)),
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
