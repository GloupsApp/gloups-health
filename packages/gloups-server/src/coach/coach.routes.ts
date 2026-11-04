import { Effect } from 'effect';
import { BadRequestException } from '../http/errors';
import { event, eventStream } from '../ai/sse';
import { z } from 'zod';
import type { CoachService } from './coach.service';
import type { QuotaService } from '../quota/quota.service';
import type { RouteRegistrar } from '../http/router';

const askSchema = z.object({ text: z.string().min(2).max(500) });

export function registerCoachRoutes(routes: RouteRegistrar, coach: CoachService, quota: QuotaService): void {
  routes.authenticated('GET', '/coach/messages', ({ userId }) =>
    Effect.all(
      {
        messages: coach.history(userId),
        lever: coach.lever(userId),
        quota: quota.peekCoach(userId),
      },
      { concurrency: 'unbounded' },
    ),
  );

  routes.authenticated('DELETE', '/coach/messages', ({ userId }) => coach.clear(userId), { status: 204 });

  /** Notes the plate an answer portioned out, through the same analysis as a typed meal. */
  routes.authenticated('POST', '/coach/messages/:id/plate', ({ userId, param }) =>
    Effect.map(coach.notePlate(userId, param('id')), (meal) => ({ meal })),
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
            const reply = yield* coach.ask(userId, parsed.data.text, (value) => {
              if (value === null) return send(event('reset', {}));
              if (typeof value === 'string') return send(event('delta', { text: value }));
              return send(event('status', value));
            });
            yield* send(event('done', reply));
          }),
        { preflight: 'forward' },
      );
    },
    { body: true },
  );
}
