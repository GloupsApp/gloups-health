import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../../http/api';
import { NotFound } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { Objective } from '../application/objective';
import { ProgressReports } from '../application/progress-reports';

export const progressRoutes = HttpApiBuilder.group(
  GloupsApi,
  'progress',
  Effect.fnUntraced(function* (handlers) {
    const progress = yield* ProgressReports;
    const objective = yield* Objective;

    return handlers
      .handle('report', () => CurrentUser.use((userId) => progress.get(userId)))
      .handle('seen', () => CurrentUser.use((userId) => objective.acknowledge(userId)).pipe(Effect.asVoid))
      .handle('undo', () =>
        CurrentUser.use((userId) =>
          objective
            .undo(userId)
            .pipe(Effect.mapError(() => NotFound.make({ message: 'adjustment_not_found' }))),
        ).pipe(Effect.asVoid),
      );
  }),
);
