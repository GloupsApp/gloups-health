import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../../http/api';
import { NotFoundException } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { created, ok, respond } from '../../http/request';
import type { Health } from '../application/health';
import type { WeightNotFound } from '../domain/errors';

/** The one place a health failure takes on an HTTP shape. */
function weightNotFound<A, R>(effect: Effect.Effect<A, WeightNotFound, R>) {
  return Effect.mapError(effect, () => new NotFoundException('weight_not_found'));
}

export function healthRoutes(health: Health['Service']) {
  return HttpApiBuilder.group(GloupsApi, 'health', (handlers) =>
    handlers
      .handle('status', () => Effect.succeed(respond({ status: 'ok' })))
      .handle('sync', ({ payload }) => CurrentUser.use((userId) => health.sync(userId, payload)).pipe(created))
      .handle('record', ({ payload }) =>
        CurrentUser.use((userId) =>
          health.recordWeight(userId, payload.kg, payload.measuredAt ?? new Date()),
        ).pipe(Effect.as({ ok: true }), created),
      )
      .handle('weights', ({ query }) =>
        CurrentUser.use((userId) => {
          const window = Math.min(365, Math.max(7, Number(query.days ?? '365') || 365));
          return Effect.map(health.history(userId, window), (weights) => ({ weights }));
        }).pipe(ok),
      )
      .handle('edit', ({ params, payload }) =>
        CurrentUser.use((userId) => health.editWeight(userId, params.id, payload.kg).pipe(weightNotFound)).pipe(ok),
      )
      .handle('remove', ({ params }) =>
        CurrentUser.use((userId) => health.deleteWeight(userId, params.id).pipe(weightNotFound)),
      ),
  );
}
