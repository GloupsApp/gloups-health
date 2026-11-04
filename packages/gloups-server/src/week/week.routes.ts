import { BadRequestException } from '../http/errors';
import { Logger } from '../logger';
import { weekRequestSchema } from '@mioum/contracts';
import { preflightEvents } from '../ai/sse';
import type { WeekService } from './week.service';
import type { RouteRegistrar } from '../http/router';

export function registerWeekRoutes(routes: RouteRegistrar, week: WeekService): void {
  const logger = new Logger('WeekRoutes');

  /** Server-sent events: each meal shows, already planned, as it is written. */
  routes.authenticated(
    'POST',
    '/week',
    ({ userId, body }) => {
      const parsed = weekRequestSchema.safeParse(body);
      if (!parsed.success) throw new BadRequestException('invalid_body');
      return preflightEvents(week.plan(userId, parsed.data), logger);
    },
    { body: true },
  );
}
