import { BadRequestException, UnprocessableEntityException } from '../../http/errors';
import { Effect } from 'effect';
import { weekRequestSchema } from '@gloups/contracts';
import { AiAnswerError } from '../../ai/errors';
import { eventStream, typedEvent } from '../../ai/sse';
import type { RouteRegistrar } from '../../http/router';
import { UserId } from '../../shared/domain/user-id';
import type { WeekPlans } from '../application/week-plans';
import type { WeekFull, WeekNotWritten } from '../domain/errors';

/** The one place a week failure takes on an HTTP shape. */
function httpFailure(error: WeekFull | WeekNotWritten) {
  return error._tag === 'WeekFull'
    ? new UnprocessableEntityException('week_full')
    : new AiAnswerError({ workflow: 'week' });
}

export function registerWeekRoutes(routes: RouteRegistrar, week: WeekPlans['Service']): void {
  /** Server-sent events: each meal shows, already planned, as it is written. */
  routes.authenticated(
    'POST',
    '/week',
    ({ userId, body }) => {
      const parsed = weekRequestSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return eventStream(
        (send) =>
          week
            .plan(UserId.make(userId), parsed.data, (value) => send(typedEvent(value)))
            .pipe(Effect.mapError(httpFailure)),
        { preflight: 'skip', heartbeat: 'still cooking' },
      );
    },
    { body: true },
  );
}
