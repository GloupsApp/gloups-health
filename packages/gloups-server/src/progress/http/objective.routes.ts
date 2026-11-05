import { Effect } from 'effect';
import { NotFoundException } from '../../http/errors';
import type { RouteRegistrar } from '../../http/router';
import { UserId } from '../../shared/domain/user-id';
import type { Objective } from '../application/objective';

export function registerObjectiveRoutes(routes: RouteRegistrar, objective: Objective['Service']): void {
  routes.authenticated('POST', '/objective/seen', ({ userId }) => objective.acknowledge(UserId.make(userId)), {
    status: 204,
  });

  routes.authenticated(
    'POST',
    '/objective/undo',
    ({ userId }) =>
      objective
        .undo(UserId.make(userId))
        .pipe(Effect.mapError(() => new NotFoundException('adjustment_not_found'))),
    { status: 204 },
  );
}
