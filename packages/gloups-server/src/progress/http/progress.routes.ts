import type { RouteRegistrar } from '../../http/router';
import { UserId } from '../../shared/domain/user-id';
import type { ProgressReports } from '../application/progress-reports';

export function registerProgressRoutes(routes: RouteRegistrar, progress: ProgressReports['Service']): void {
  routes.authenticated('GET', '/progress', ({ userId }) => {
    return progress.get(UserId.make(userId));
  });
}
