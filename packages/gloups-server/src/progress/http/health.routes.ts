import { Effect } from 'effect';
import { BadRequestException, NotFoundException } from '../../http/errors';
import { z } from 'zod';
import { isoDateSchema } from '@gloups/contracts';
import type { RouteRegistrar } from '../../http/router';
import { UserId } from '../../shared/domain/user-id';
import type { Health } from '../application/health';
import type { WeightNotFound } from '../domain/errors';
import { WeightEntryId } from '../domain/health';

const syncSchema = z.object({
  activity: z
    .array(
      z.object({
        date: isoDateSchema,
        activeKcal: z.number().int().min(0).max(20000),
        steps: z.number().int().min(0).max(200000),
      }),
    )
    .max(90),
  weights: z
    .array(
      z.object({
        measuredAt: z.coerce.date(),
        kg: z.number().min(20).max(400),
      }),
    )
    // Two years of daily readings, what the phone sends on its first sync.
    .max(800),
});

const weightSchema = z.object({
  kg: z.number().min(20).max(400),
  measuredAt: z.coerce.date().optional(),
});

const weightPatchSchema = z.object({ kg: z.number().min(20).max(400) });

/** The one place a health failure takes on an HTTP shape. */
function weightNotFound<A, R>(effect: Effect.Effect<A, WeightNotFound, R>) {
  return Effect.mapError(effect, () => new NotFoundException('weight_not_found'));
}

export function registerHealthRoutes(routes: RouteRegistrar, health: Health['Service']): void {
  routes.public('GET', '/health', () => Effect.succeed({ status: 'ok' }));

  routes.authenticated(
    'POST',
    '/health/sync',
    ({ userId, body }) => {
      const parsed = syncSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return health.sync(UserId.make(userId), parsed.data);
    },
    { body: true },
  );

  routes.authenticated(
    'POST',
    '/health/weight',
    ({ userId, body }) =>
      Effect.gen(function* () {
        const parsed = weightSchema.safeParse(body);
        if (!parsed.success) return yield* Effect.fail(new BadRequestException('invalid_body'));

        yield* health.recordWeight(UserId.make(userId), parsed.data.kg, parsed.data.measuredAt ?? new Date());
        return { ok: true };
      }),
    { body: true },
  );

  routes.authenticated('GET', '/health/weight', ({ userId, query: searchParam }) =>
    Effect.gen(function* () {
      const days = searchParam('days');
      const window = Math.min(365, Math.max(7, Number(days ?? '365') || 365));
      return { weights: yield* health.history(UserId.make(userId), window) };
    }),
  );

  routes.authenticated(
    'PATCH',
    '/health/weight/:id',
    ({ userId, param, body }) => {
      const id = WeightEntryId.make(param('id'));
      const parsed = weightPatchSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return health.editWeight(UserId.make(userId), id, parsed.data.kg).pipe(weightNotFound);
    },
    { body: true },
  );

  routes.authenticated(
    'DELETE',
    '/health/weight/:id',
    ({ userId, param }) =>
      Effect.gen(function* () {
        const id = WeightEntryId.make(param('id'));
        yield* health.deleteWeight(UserId.make(userId), id).pipe(weightNotFound);
      }),
    { status: 204 },
  );
}
