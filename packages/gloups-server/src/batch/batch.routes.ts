import { BadRequestException } from '../http/errors';
import { Logger } from '../logger';
import { batchRequestSchema } from '@mioum/contracts';
import { z } from 'zod';
import { preflightEvents } from '../ai/sse';
import type { BatchService } from './batch.service';
import type { RouteRegistrar } from '../http/router';

const swapSchema = z.object({ recipe: z.number().int().nonnegative() });

export function registerBatchRoutes(routes: RouteRegistrar, batch: BatchService): void {
  const logger = new Logger('BatchRoutes');

  /** Server-sent events: each dish shows as it is written, the boxes come last. */
  routes.authenticated(
    'POST',
    '/batch',
    ({ userId, body }) => {
      const parsed = batchRequestSchema.safeParse(body);
      if (!parsed.success) throw new BadRequestException('invalid_body');

      return preflightEvents(batch.compose(userId, parsed.data), logger);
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
      if (!parsed.success) throw new BadRequestException('invalid_body');
      return preflightEvents(batch.swap(userId, id, parsed.data.recipe), logger);
    },
    { body: true },
  );

  routes.authenticated('GET', '/batch/draft', async ({ userId }) => {
    return { batch: await batch.draft(userId) };
  });

  routes.authenticated('GET', '/batch/current', async ({ userId }) => {
    return { batch: await batch.current(userId) };
  });

  routes.authenticated('POST', '/batch/:id/confirm', ({ userId, param }) => {
    const id = param('id');
    return batch.confirm(userId, id);
  });

  routes.authenticated(
    'DELETE',
    '/batch/:id',
    async ({ userId, param }) => {
      const id = param('id');
      await batch.remove(userId, id);
    },
    { status: 204 },
  );
}
