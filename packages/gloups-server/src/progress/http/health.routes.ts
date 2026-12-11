import { Array as Arr, DateTime, Effect, Number as Num } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../../http/api';
import { NotFound } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { Health } from '../application/health';
import type { WeightNotFound } from '../domain/errors';
import type { WeighIn } from '../domain/health';

/** The one place a health failure takes on an HTTP shape. */
function weightNotFound<A, R>(effect: Effect.Effect<A, WeightNotFound, R>) {
  return Effect.mapError(effect, () => NotFound.make({ message: 'weight_not_found' }));
}

/** The app reads a reading's source in capitals, whatever the database calls it. */
function wire(weighIn: WeighIn) {
  return { ...weighIn, source: weighIn.source === 'manual' ? ('MANUAL' as const) : ('HEALTH' as const) };
}

export const healthRoutes = HttpApiBuilder.group(
  GloupsApi,
  'health',
  Effect.fnUntraced(function* (handlers) {
    const health = yield* Health;

    return handlers
      .handle('status', () => Effect.succeed({ status: 'ok' }))
      .handle('sync', ({ payload }) => CurrentUser.use((userId) => health.sync(userId, payload)))
      .handle('record', ({ payload }) =>
        CurrentUser.use((userId) =>
          Effect.flatMap(DateTime.nowAsDate, (now) =>
            health.recordWeight(userId, payload.kg, payload.measuredAt ?? now),
          ),
        ).pipe(Effect.as({ ok: true })),
      )
      .handle('weights', ({ query }) =>
        CurrentUser.use((userId) => {
          const window = Num.clamp(Number(query.days ?? '365') || 365, { minimum: 7, maximum: 365 });
          return Effect.map(health.history(userId, window), (weights) => ({ weights: Arr.map(weights, wire) }));
        }),
      )
      .handle('edit', ({ params, payload }) =>
        CurrentUser.use((userId) =>
          health.editWeight(userId, params.id, payload.kg).pipe(weightNotFound, Effect.map(wire)),
        ),
      )
      .handle('remove', ({ params }) =>
        CurrentUser.use((userId) => health.deleteWeight(userId, params.id).pipe(weightNotFound)),
      );
  }),
);
