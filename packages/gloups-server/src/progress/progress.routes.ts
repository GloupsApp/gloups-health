import type { ProgressService } from './progress.service';
import type { RouteRegistrar } from '../http/router';

export function registerProgressRoutes(routes: RouteRegistrar, progress: ProgressService): void {
  routes.authenticated('GET', '/progress', ({ userId }) => {
    return progress.get(userId);
  });
}
