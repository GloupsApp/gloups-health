import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { AiAnswerError } from '../../ai/errors';
import { eventStream, typedEvent } from '../../ai/sse';
import { GloupsApi } from '../../http/api';
import { type Forbidden, NotFound, type Unauthorized, type Unavailable } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { RequestLanguage } from '../../shared/domain/language';
import { refuseUpstream } from '../../http/upstream';
import type { AccountGone, QuotaExhausted } from '../../shared/domain/refusals';
import { Batches } from '../application/batches';
import type { BatchNotFound, BatchNotWritten, RecipeNotFound } from '../domain/errors';

type BatchFailure = AccountGone | BatchNotFound | BatchNotWritten | QuotaExhausted | RecipeNotFound;

/** The one place a batch failure takes on an HTTP shape. */
function refuseBatch(
  error: BatchFailure,
): Effect.Effect<never, Forbidden | NotFound | Unauthorized | Unavailable> {
  switch (error._tag) {
    case 'AccountGone':
    case 'QuotaExhausted':
      return refuseUpstream(error);
    case 'BatchNotFound':
      return Effect.fail(NotFound.make({ message: 'batch_not_found' }));
    case 'RecipeNotFound':
      return Effect.fail(NotFound.make({ message: 'recipe_not_found' }));
    case 'BatchNotWritten':
      return Effect.die(AiAnswerError.make({ workflow: 'batch' }));
  }
}

const stream = { preflight: 'skip', heartbeat: 'still cooking' } as const;

export const batchRoutes = HttpApiBuilder.group(
  GloupsApi,
  'batch',
  Effect.fnUntraced(function* (handlers) {
    const batch = yield* Batches;

    return (
      handlers
        /** Server-sent events: each dish shows as it is written, the boxes come last. */
        .handle('compose', ({ payload }) =>
          CurrentUser.use((userId) =>
            RequestLanguage.use((language) =>
              eventStream(
                (send) =>
                  batch
                    .compose(userId, payload, language, (value) => send(typedEvent(value)))
                    .pipe(Effect.catch(refuseBatch)),
                stream,
              ),
            ),
          ),
        )
        /** The same stream, rewritten around one new dish. */
        .handle('swap', ({ params, payload }) =>
          CurrentUser.use((userId) =>
            RequestLanguage.use((language) =>
              eventStream(
                (send) =>
                  batch
                    .swap(userId, params.id, payload.recipe, language, (value) => send(typedEvent(value)))
                    .pipe(Effect.catch(refuseBatch)),
                stream,
              ),
            ),
          ),
        )
        .handle('draft', () =>
          CurrentUser.use((userId) => Effect.map(batch.draft(userId), (draft) => ({ batch: draft }))),
        )
        .handle('current', () =>
          CurrentUser.use((userId) => Effect.map(batch.current(userId), (current) => ({ batch: current }))),
        )
        .handle('confirm', ({ params }) =>
          CurrentUser.use((userId) =>
            RequestLanguage.use((language) =>
              batch.confirm(userId, params.id, language).pipe(Effect.catch(refuseBatch)),
            ),
          ),
        )
        .handle('remove', ({ params }) =>
          CurrentUser.use((userId) => batch.remove(userId, params.id).pipe(Effect.catch(refuseBatch))).pipe(
            Effect.asVoid,
          ),
        )
    );
  }),
);
