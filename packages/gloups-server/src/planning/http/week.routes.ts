import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { AiAnswerError } from '../../ai/errors';
import { eventStream, typedEvent } from '../../ai/sse';
import { GloupsApi } from '../../http/api';
import { UnprocessableEntityException } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import type { WeekPlans } from '../application/week-plans';
import type { WeekFull, WeekNotWritten } from '../domain/errors';

/** The one place a week failure takes on an HTTP shape. */
function httpFailure(error: WeekFull | WeekNotWritten) {
  return error._tag === 'WeekFull'
    ? new UnprocessableEntityException('week_full')
    : new AiAnswerError({ workflow: 'week' });
}

export function weekRoutes(week: WeekPlans['Service']) {
  return HttpApiBuilder.group(GloupsApi, 'week', (handlers) =>
    /** Server-sent events: each meal shows, already planned, as it is written. */
    handlers.handle('plan', ({ payload }) =>
      CurrentUser.use((userId) =>
        eventStream(
          (send) =>
            week
              .plan(userId, payload, (value) => send(typedEvent(value)))
              .pipe(Effect.mapError(httpFailure)),
          { preflight: 'skip', heartbeat: 'still cooking' },
        ),
      ),
    ),
  );
}
