import { BadRequestException, NotFoundException } from '../../http/errors';
import { Effect } from 'effect';
import { batchRequestSchema } from '@gloups/contracts';
import { z } from 'zod';
import { AiAnswerError } from '../../ai/errors';
import { eventStream, typedEvent } from '../../ai/sse';
import type { RouteRegistrar } from '../../http/router';
import { UserId } from '../../shared/domain/user-id';
import type { Batches } from '../application/batches';
import { BatchId } from '../domain/batch';
import type { BatchNotFound, BatchNotWritten, RecipeNotFound } from '../domain/errors';

const swapSchema = z.object({ recipe: z.number().int().nonnegative() });

type BatchFailure = BatchNotFound | BatchNotWritten | RecipeNotFound;

/** The one place a batch failure takes on an HTTP shape. */
function httpFailure(error: BatchFailure) {
  if (error._tag === 'BatchNotWritten') return new AiAnswerError({ workflow: 'batch' });
  return new NotFoundException(error._tag === 'BatchNotFound' ? 'batch_not_found' : 'recipe_not_found');
}

export function registerBatchRoutes(routes: RouteRegistrar, batch: Batches['Service']): void {
  /** Server-sent events: each dish shows as it is written, the boxes come last. */
  routes.authenticated(
    'POST',
    '/batch',
    ({ userId, body }) => {
      const parsed = batchRequestSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));

      return eventStream(
        (send) =>
          batch
            .compose(UserId.make(userId), parsed.data, (value) => send(typedEvent(value)))
            .pipe(Effect.mapError(httpFailure)),
        { preflight: 'skip', heartbeat: 'still cooking' },
      );
    },
    { body: true },
  );

  /** The same stream, rewritten around one new dish. */
  routes.authenticated(
    'POST',
    '/batch/:id/swap',
    ({ userId, param, body }) => {
      const id = BatchId.make(param('id'));
      const parsed = swapSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return eventStream(
        (send) =>
          batch
            .swap(UserId.make(userId), id, parsed.data.recipe, (value) => send(typedEvent(value)))
            .pipe(Effect.mapError(httpFailure)),
        {
          preflight: 'skip',
          heartbeat: 'still cooking',
        },
      );
    },
    { body: true },
  );

  routes.authenticated('GET', '/batch/draft', ({ userId }) =>
    Effect.map(batch.draft(UserId.make(userId)), (batch) => ({ batch })),
  );

  routes.authenticated('GET', '/batch/current', ({ userId }) =>
    Effect.map(batch.current(UserId.make(userId)), (batch) => ({ batch })),
  );

  routes.authenticated('POST', '/batch/:id/confirm', ({ userId, param }) => {
    const id = BatchId.make(param('id'));
    return batch.confirm(UserId.make(userId), id).pipe(Effect.mapError(httpFailure));
  });

  routes.authenticated(
    'DELETE',
    '/batch/:id',
    ({ userId, param }) =>
      batch.remove(UserId.make(userId), BatchId.make(param('id'))).pipe(Effect.mapError(httpFailure)),
    { status: 204 },
  );
}
