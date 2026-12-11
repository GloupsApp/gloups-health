import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { AiAnswerError } from '../../ai/errors';
import { eventStream, typedEvent } from '../../ai/sse';
import { GloupsApi } from '../../http/api';
import { type Forbidden, type Unauthorized, type Unavailable, UnprocessableEntity } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { RequestLanguage } from '../../shared/domain/language';
import { refuseUpstream } from '../../http/upstream';
import type { AccountGone, QuotaExhausted } from '../../shared/domain/refusals';
import { WeekPlans } from '../application/week-plans';
import type { WeekFull, WeekNotWritten } from '../domain/errors';

/** The one place a week failure takes on an HTTP shape. */
function refuseWeek(
  error: AccountGone | QuotaExhausted | WeekFull | WeekNotWritten,
): Effect.Effect<never, Forbidden | Unauthorized | Unavailable | UnprocessableEntity> {
  switch (error._tag) {
    case 'AccountGone':
    case 'QuotaExhausted':
      return refuseUpstream(error);
    case 'WeekFull':
      return Effect.fail(UnprocessableEntity.make({ message: 'week_full' }));
    case 'WeekNotWritten':
      return Effect.die(AiAnswerError.make({ workflow: 'week' }));
  }
}

export const weekRoutes = HttpApiBuilder.group(
  GloupsApi,
  'week',
  Effect.fnUntraced(function* (handlers) {
    const week = yield* WeekPlans;

    return (
      /** Server-sent events: each meal shows, already planned, as it is written. */
      handlers.handle('plan', ({ payload }) =>
        CurrentUser.use((userId) =>
          RequestLanguage.use((language) =>
            eventStream(
              (send) =>
                week
                  .plan(userId, payload, language, (value) => send(typedEvent(value)))
                  .pipe(Effect.catch(refuseWeek)),
              { preflight: 'skip', heartbeat: 'still cooking' },
            ),
          ),
        ),
      )
    );
  }),
);
