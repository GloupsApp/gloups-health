import { Array as Arr, Effect, Layer, String as Str } from 'effect';
import { dual } from 'effect/Function';
import { HttpRouter, HttpServerError, HttpServerResponse } from 'effect/http';
import { HttpApiBuilder } from 'effect/http-api';
import { agentsPreflight, agentsRoutes } from '../account/http/agents.routes';
import { billingRoutes, signedWebhookLayer } from '../account/http/billing.routes';
import { profileRoutes } from '../account/http/profile.routes';
import { agentRoutes } from '../account/http/agent.routes';
import { mcpRoutes } from '../mcp/mcp.routes';
import { signInRoutes } from '../account/http/sign-in.routes';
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
import { type EdgeRateCheck, RateLimiter } from './rate-limit';

const groups = Layer.mergeAll(
  agentsRoutes,
  analysisRoutes,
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

type ApiRoutes = ReturnType<typeof routesFor>;

/**
 * Every route, behind its middleware. The web's origin and the edge check are
 * passed even when there is none, so the pipeable form reads the same.
 */
export const apiRoutes: {
  (
    throttleRequests: boolean,
    webOrigin: string | undefined,
    edgeLimit: EdgeRateCheck | undefined,
  ): (billing: BillingConfig) => ApiRoutes;
  (
    billing: BillingConfig,
    throttleRequests: boolean,
    webOrigin: string | undefined,
    edgeLimit: EdgeRateCheck | undefined,
  ): ApiRoutes;
} = dual(4, routesFor);

function routesFor(
  billing: BillingConfig,
  throttleRequests: boolean,
  webOrigin: string | undefined,
  edgeLimit: EdgeRateCheck | undefined,
) {
  // One limiter for every route, or none when requests are not counted.
  const limiter = throttleRequests ? new RateLimiter(edgeLimit) : undefined;
  const middleware = Layer.merge(middlewareLayer(limiter, webOrigin), signedWebhookLayer(billing));
  return Layer.mergeAll(
    HttpApiBuilder.layer(GloupsApi).pipe(Layer.provide(groups), Layer.provide(middleware)),
    signInRoutes(limiter, webOrigin),
    agentRoutes,
    agentsPreflight(webOrigin),
    mcpRoutes(limiter),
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
            const path = Arr.headNonEmpty(Str.split(url, '?'));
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
