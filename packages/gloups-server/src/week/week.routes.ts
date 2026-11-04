import { BadRequestException } from '../http/errors';
import { Effect } from 'effect';
import { weekRequestSchema } from '@mioum/contracts';
import { eventStream, typedEvent } from '../ai/sse';
import type { WeekService } from './week.service';
import type { RouteRegistrar } from '../http/router';

export function registerWeekRoutes(routes: RouteRegistrar, week: WeekService): void {
  /** Server-sent events: each meal shows, already planned, as it is written. */
  routes.authenticated(
    'POST',
    '/week',
    ({ userId, body }) => {
      const parsed = weekRequestSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return eventStream((send) => week.plan(userId, parsed.data, (value) => send(typedEvent(value))), {
        preflight: 'skip',
        heartbeat: 'still cooking',
      });
    },
    { body: true },
  );
}
