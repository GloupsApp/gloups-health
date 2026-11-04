import { BadRequestException } from '../http/errors';
import { event, eventStream } from '../ai/sse';
import { z } from 'zod';
import type { CoachService } from './coach.service';
import type { QuotaService } from '../quota/quota.service';
import type { RouteRegistrar } from '../http/router';

const askSchema = z.object({ text: z.string().min(2).max(500) });

export function registerCoachRoutes(
  routes: RouteRegistrar,
  coach: CoachService,
  quota: QuotaService,
): void {
  routes.authenticated('GET', '/coach/messages', async ({ userId }) => {
    const [messages, lever, quotaState] = await Promise.all([
      coach.history(userId),
      coach.lever(userId),
      quota.peekCoach(userId),
    ]);
    return { messages, lever, quota: quotaState };
  });

  routes.authenticated(
    'DELETE',
    '/coach/messages',
    async ({ userId }) => {
      await coach.clear(userId);
    },
    { status: 204 },
  );

  /** Notes the plate an answer portioned out, through the same analysis as a typed meal. */
  routes.authenticated('POST', '/coach/messages/:id/plate', async ({ userId, param }) => {
    const id = param('id');
    return { meal: await coach.notePlate(userId, id) };
  });

  /** Server-sent events: the answer is read as it is written. */
  routes.authenticated(
    'POST',
    '/coach/messages',
    async ({ userId, body }) => {
      const parsed = askSchema.safeParse(body);
      if (!parsed.success) throw new BadRequestException('invalid_body');

      const turn = coach.ask(userId, parsed.data.text);

      // Drawing the first word before the head goes out keeps a spent quota or a
      // model that will not answer a plain HTTP error, rather than a failure
      // buried in an event the client has to be told about twice.
      const first = await turn.next();
      return eventStream(turn, {
        first,
        event(value) {
          if (value === null) return event('reset', {});
          if (typeof value === 'string') return event('delta', { text: value });
          return event('status', value);
        },
        done: (value) => event('done', value),
      });
    },
    { body: true },
  );
}
