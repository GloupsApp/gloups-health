import { Effect } from 'effect';
import { BadRequestException } from '../http/errors';
import { z } from 'zod';
import { isoDateSchema } from '@mioum/contracts';
import type { HealthService } from './health.service';
import type { RouteRegistrar } from '../http/router';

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

export function registerHealthRoutes(routes: RouteRegistrar, health: HealthService): void {
  routes.public('GET', '/health', () => Effect.succeed({ status: 'ok' }));

  routes.authenticated(
    'POST',
    '/health/sync',
    ({ userId, body }) => {
      const parsed = syncSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return health.sync(userId, parsed.data);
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

        yield* health.recordWeight(userId, parsed.data.kg, parsed.data.measuredAt ?? new Date());
        return { ok: true };
      }),
    { body: true },
  );

  routes.authenticated('GET', '/health/weight', ({ userId, query: searchParam }) =>
    Effect.gen(function* () {
      const days = searchParam('days');
      const window = Math.min(365, Math.max(7, Number(days ?? '365') || 365));
      return { weights: yield* health.history(userId, window) };
    }),
  );

  routes.authenticated(
    'PATCH',
    '/health/weight/:id',
    ({ userId, param, body }) => {
      const id = param('id');
      const parsed = weightPatchSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return health.editWeight(userId, id, parsed.data.kg);
    },
    { body: true },
  );

  routes.authenticated(
    'DELETE',
    '/health/weight/:id',
    ({ userId, param }) =>
      Effect.gen(function* () {
        const id = param('id');
        yield* health.deleteWeight(userId, id);
      }),
    { status: 204 },
  );
}
