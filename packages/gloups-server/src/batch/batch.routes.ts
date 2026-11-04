import { BadRequestException } from '../http/errors';
import { Effect } from 'effect';
import { batchRequestSchema } from '@mioum/contracts';
import { z } from 'zod';
import { eventStream, typedEvent } from '../ai/sse';
import type { BatchService } from './batch.service';
import type { RouteRegistrar } from '../http/router';

const swapSchema = z.object({ recipe: z.number().int().nonnegative() });

export function registerBatchRoutes(routes: RouteRegistrar, batch: BatchService): void {
  /** Server-sent events: each dish shows as it is written, the boxes come last. */
  routes.authenticated(
    'POST',
    '/batch',
    ({ userId, body }) => {
      const parsed = batchRequestSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));

      return eventStream((send) => batch.compose(userId, parsed.data, (value) => send(typedEvent(value))), {
        preflight: 'skip',
        heartbeat: 'still cooking',
      });
    },
    { body: true },
  );

  /** The same stream, rewritten around one new dish. */
  routes.authenticated(
    'POST',
    '/batch/:id/swap',
    ({ userId, param, body }) => {
      const id = param('id');
      const parsed = swapSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return eventStream(
        (send) => batch.swap(userId, id, parsed.data.recipe, (value) => send(typedEvent(value))),
        {
          preflight: 'skip',
          heartbeat: 'still cooking',
        },
      );
    },
    { body: true },
  );

  routes.authenticated('GET', '/batch/draft', ({ userId }) =>
    Effect.map(batch.draft(userId), (batch) => ({ batch })),
  );

  routes.authenticated('GET', '/batch/current', ({ userId }) =>
    Effect.map(batch.current(userId), (batch) => ({ batch })),
  );

  routes.authenticated('POST', '/batch/:id/confirm', ({ userId, param }) => {
    const id = param('id');
    return batch.confirm(userId, id);
  });

  routes.authenticated('DELETE', '/batch/:id', ({ userId, param }) => batch.remove(userId, param('id')), {
    status: 204,
  });
}
