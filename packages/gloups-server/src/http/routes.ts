import { Effect, Layer } from 'effect';
import { HttpRouter, HttpServerError, HttpServerResponse } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import { authRoutes } from '../account/http/auth.routes';
import { billingRoutes, signedWebhookLayer } from '../account/http/billing.routes';
import { profileRoutes } from '../account/http/profile.routes';
import { catalogRoutes } from '../catalog/http/catalog.routes';
import { coachRoutes } from '../coaching/http/coach.routes';
import type { BillingConfig } from '../config';
import { analysisRoutes } from '../logging/http/analysis.routes';
import { daysRoutes } from '../logging/http/days.routes';
import { favoritesRoutes } from '../logging/http/favorites.routes';
import { mealsRoutes } from '../logging/http/meals.routes';
import { batchRoutes } from '../planning/http/batch.routes';
import { ideasRoutes } from '../planning/http/ideas.routes';
import { plannedRoutes } from '../planning/http/planning.routes';
import { shoppingRoutes } from '../planning/http/shopping.routes';
import { weekRoutes } from '../planning/http/week.routes';
import { mobileEventsRoutes } from '../observability/mobile-events.routes';
import { privacyPage } from '../privacy.routes';
import { healthRoutes } from '../progress/http/health.routes';
import { progressRoutes } from '../progress/http/progress.routes';
import { GloupsApi } from './api';
import { healthzRoute } from './healthz';
import { middlewareLayer } from './middleware';

const groups = Layer.mergeAll(
  analysisRoutes,
  authRoutes,
  batchRoutes,
  billingRoutes,
  catalogRoutes,
  coachRoutes,
  daysRoutes,
  favoritesRoutes,
  healthRoutes,
  ideasRoutes,
  mealsRoutes,
  mobileEventsRoutes,
  plannedRoutes,
  HttpApiBuilder.group(GloupsApi, 'privacy', (handlers) => handlers.handle('page', () => privacyPage)),
  profileRoutes,
  progressRoutes,
  shoppingRoutes,
  weekRoutes,
);

export function apiRoutes(billing: BillingConfig, throttleRequests: boolean) {
  const middleware = Layer.merge(middlewareLayer(throttleRequests), signedWebhookLayer(billing));
  return Layer.mergeAll(
    HttpApiBuilder.layer(GloupsApi).pipe(Layer.provide(groups), Layer.provide(middleware)),
    healthzRoute,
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
