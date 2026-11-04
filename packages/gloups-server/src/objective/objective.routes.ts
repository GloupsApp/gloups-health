import type { AdaptService } from './adapt.service';
import type { RouteRegistrar } from '../http/router';

export function registerObjectiveRoutes(routes: RouteRegistrar, adapt: AdaptService): void {
  routes.authenticated('POST', '/objective/seen', ({ userId }) => adapt.acknowledge(userId), { status: 204 });

  routes.authenticated('POST', '/objective/undo', ({ userId }) => adapt.undo(userId), { status: 204 });
}
