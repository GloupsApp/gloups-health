import type { AdaptService } from './adapt.service';
import type { RouteRegistrar } from '../http/router';

export function registerObjectiveRoutes(routes: RouteRegistrar, adapt: AdaptService): void {
  routes.authenticated(
    'POST',
    '/objective/seen',
    async ({ userId }) => {
      await adapt.acknowledge(userId);
    },
    { status: 204 },
  );

  routes.authenticated(
    'POST',
    '/objective/undo',
    async ({ userId }) => {
      await adapt.undo(userId);
    },
    { status: 204 },
  );
}
