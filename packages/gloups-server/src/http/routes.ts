import { Effect, Layer, type Scope } from 'effect';
import { HttpRouter, HttpServerError, HttpServerResponse } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import type { Auth } from '../account/application/auth';
import type { Billing } from '../account/application/billing';
import type { Profiles } from '../account/application/profiles';
import { authRoutes, authenticator } from '../account/http/auth.routes';
import { billingRoutes, signedWebhookLayer } from '../account/http/billing.routes';
import { profileRoutes } from '../account/http/profile.routes';
import type { QuotaService } from '../account/http/quota';
import type { Catalog } from '../catalog/application/catalog';
import { catalogRoutes } from '../catalog/http/catalog.routes';
import type { CatalogImagesService } from '../catalog/infrastructure/images.service';
import type { OfflineCatalogService } from '../catalog/infrastructure/offline.service';
import type { Coach } from '../coaching/application/coach';
import type { Tips } from '../coaching/application/tips';
import { coachRoutes } from '../coaching/http/coach.routes';
import type { BillingConfig } from '../config';
import type { Database } from '../db/database';
import type { Analysis } from '../logging/application/analysis';
import type { Days } from '../logging/application/days';
import type { Favorites } from '../logging/application/favorites';
import { analysisRoutes, type AnalysisService } from '../logging/http/analysis.routes';
import { daysRoutes } from '../logging/http/days.routes';
import { favoritesRoutes } from '../logging/http/favorites.routes';
import type { MealsService } from '../logging/http/meals';
import { mealsRoutes } from '../logging/http/meals.routes';
import type { PhotoStorageService } from '../logging/infrastructure/analysis/photo-storage.service';
import type { Batches } from '../planning/application/batches';
import type { Ideas } from '../planning/application/ideas';
import type { Planning } from '../planning/application/planning';
import type { Shopping } from '../planning/application/shopping';
import type { WeekPlans } from '../planning/application/week-plans';
import { batchRoutes } from '../planning/http/batch.routes';
import { ideasRoutes } from '../planning/http/ideas.routes';
import { plannedRoutes } from '../planning/http/planning.routes';
import { shoppingRoutes } from '../planning/http/shopping.routes';
import { weekRoutes } from '../planning/http/week.routes';
import { privacyPage } from '../privacy.routes';
import type { Health } from '../progress/application/health';
import type { Objective } from '../progress/application/objective';
import type { ProgressReports } from '../progress/application/progress-reports';
import { healthRoutes } from '../progress/http/health.routes';
import { progressRoutes } from '../progress/http/progress.routes';
import { GloupsApi } from './api';
import { middlewareLayer } from './middleware';
import { RateLimiter } from './rate-limit';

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

export function apiRoutes(services: ApiServices, producerScope: Scope.Scope, throttleRequests: boolean) {
  const limiter = throttleRequests ? new RateLimiter() : undefined;
  const groups = Layer.mergeAll(
    analysisRoutes(services.analysis, services.photoAnalysis),
    authRoutes(services.auth),
    batchRoutes(services.batch),
    billingRoutes(services.billing),
    catalogRoutes(services.catalog, services.offlineCatalog, services.catalogImages),
    coachRoutes(services.coach, services.tips, services.quota),
    daysRoutes(services.days),
    favoritesRoutes(services.favorites),
    healthRoutes(services.health),
    ideasRoutes(services.ideas),
    mealsRoutes(services.meals, services.photoStorage),
    plannedRoutes(services.planned),
    HttpApiBuilder.group(GloupsApi, 'privacy', (handlers) => handlers.handle('page', () => privacyPage)),
    profileRoutes(services.profile, services.quota, services.db),
    progressRoutes(services.progress, services.adapt),
    shoppingRoutes(services.shopping),
    weekRoutes(services.week),
  );
  const middleware = Layer.merge(
    middlewareLayer(authenticator(services.auth), producerScope, limiter),
    signedWebhookLayer(services.billingConfig),
  );
  return Layer.merge(
    HttpApiBuilder.layer(GloupsApi).pipe(Layer.provide(groups), Layer.provide(middleware)),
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
