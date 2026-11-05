import { Effect } from 'effect';
import { BadRequestException, NotFoundException } from '../../http/errors';
import { event, eventStream } from '../../ai/sse';
import { z } from 'zod';
import type { QuotaService } from '../../account/http/quota';
import type { RouteRegistrar } from '../../http/router';
import { UserId } from '../../shared/domain/user-id';
import type { Coach, PlateNotFound } from '../application/coach';
import type { CoachUpstream } from '../application/coach-ports';

const askSchema = z.object({ text: z.string().min(2).max(500) });

/** The one place a coach failure takes on an HTTP shape. */
function httpFailure(error: CoachUpstream | PlateNotFound): Error {
  return error._tag === 'CoachUpstream' ? error.cause : new NotFoundException('plate_not_found');
}

export function registerCoachRoutes(
  routes: RouteRegistrar,
  coach: Coach['Service'],
  quota: QuotaService,
): void {
  routes.authenticated('GET', '/coach/messages', ({ userId }) =>
    Effect.all(
      {
        messages: coach.history(UserId.make(userId)),
        lever: coach.lever(UserId.make(userId)),
        quota: quota.peekCoach(userId),
      },
      { concurrency: 'unbounded' },
    ),
  );

  routes.authenticated('DELETE', '/coach/messages', ({ userId }) => coach.clear(UserId.make(userId)), { status: 204 });

  /** Notes the plate an answer portioned out, through the same analysis as a typed meal. */
  routes.authenticated('POST', '/coach/messages/:id/plate', ({ userId, param }) =>
    coach.notePlate(UserId.make(userId), param('id')).pipe(
      Effect.map((meal) => ({ meal })),
      Effect.mapError(httpFailure),
    ),
  );

  /** Server-sent events: the answer is read as it is written. */
  routes.authenticated(
    'POST',
    '/coach/messages',
    ({ userId, body }) => {
      const parsed = askSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));

      return eventStream(
        (send) =>
          Effect.gen(function* () {
            const reply = yield* coach
              .ask(UserId.make(userId), parsed.data.text, (value) => {
                if (value === null) return send(event('reset', {}));
                if (typeof value === 'string') return send(event('delta', { text: value }));
                return send(event('status', value));
              })
              .pipe(Effect.mapError(httpFailure));
            yield* send(event('done', reply));
          }),
        { preflight: 'forward' },
      );
    },
    { body: true },
  );
}
