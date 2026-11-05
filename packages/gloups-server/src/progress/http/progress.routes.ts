import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../../http/api';
import { NotFoundException } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { ok } from '../../http/request';
import type { Objective } from '../application/objective';
import type { ProgressReports } from '../application/progress-reports';

export function progressRoutes(progress: ProgressReports['Service'], objective: Objective['Service']) {
  return HttpApiBuilder.group(GloupsApi, 'progress', (handlers) =>
    handlers
      .handle('report', () => CurrentUser.use((userId) => progress.get(userId)).pipe(ok))
      .handle('seen', () => CurrentUser.use((userId) => objective.acknowledge(userId)).pipe(Effect.asVoid))
      .handle('undo', () =>
        CurrentUser.use((userId) =>
          objective.undo(userId).pipe(Effect.mapError(() => new NotFoundException('adjustment_not_found'))),
        ).pipe(Effect.asVoid),
      ),
  );
}
