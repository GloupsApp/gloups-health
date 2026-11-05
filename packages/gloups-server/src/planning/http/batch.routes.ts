import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { AiAnswerError } from '../../ai/errors';
import { eventStream, typedEvent } from '../../ai/sse';
import { GloupsApi } from '../../http/api';
import { NotFoundException } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { created, ok } from '../../http/request';
import type { Batches } from '../application/batches';
import type { BatchNotFound, BatchNotWritten, RecipeNotFound } from '../domain/errors';

type BatchFailure = BatchNotFound | BatchNotWritten | RecipeNotFound;

/** The one place a batch failure takes on an HTTP shape. */
function httpFailure(error: BatchFailure) {
  if (error._tag === 'BatchNotWritten') return new AiAnswerError({ workflow: 'batch' });
  return new NotFoundException(error._tag === 'BatchNotFound' ? 'batch_not_found' : 'recipe_not_found');
}

const stream = { preflight: 'skip', heartbeat: 'still cooking' } as const;

export function batchRoutes(batch: Batches['Service']) {
  return HttpApiBuilder.group(GloupsApi, 'batch', (handlers) =>
    handlers
      /** Server-sent events: each dish shows as it is written, the boxes come last. */
      .handle('compose', ({ payload }) =>
        CurrentUser.use((userId) =>
          eventStream(
            (send) =>
              batch
                .compose(userId, payload, (value) => send(typedEvent(value)))
                .pipe(Effect.mapError(httpFailure)),
            stream,
          ),
        ),
      )
      /** The same stream, rewritten around one new dish. */
      .handle('swap', ({ params, payload }) =>
        CurrentUser.use((userId) =>
          eventStream(
            (send) =>
              batch
                .swap(userId, params.id, payload.recipe, (value) => send(typedEvent(value)))
                .pipe(Effect.mapError(httpFailure)),
            stream,
          ),
        ),
      )
      .handle('draft', () =>
        CurrentUser.use((userId) => Effect.map(batch.draft(userId), (draft) => ({ batch: draft }))).pipe(ok),
      )
      .handle('current', () =>
        CurrentUser.use((userId) => Effect.map(batch.current(userId), (current) => ({ batch: current }))).pipe(ok),
      )
      .handle('confirm', ({ params }) =>
        CurrentUser.use((userId) => batch.confirm(userId, params.id).pipe(Effect.mapError(httpFailure))).pipe(created),
      )
      .handle('remove', ({ params }) =>
        CurrentUser.use((userId) => batch.remove(userId, params.id).pipe(Effect.mapError(httpFailure))).pipe(
          Effect.asVoid,
        ),
      ),
  );
}
