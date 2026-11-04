import { BadRequestException } from '../http/errors';
import type { DaysService } from './days.service';
import { hungerLevelSchema, isoDateSchema } from '@mioum/contracts';
import { z } from 'zod';
import type { RouteRegistrar } from '../http/router';

const hungerSchema = z.object({ level: hungerLevelSchema });

/** A snack is never missed: only a meal can be said to be skipped. */
const fastedSchema = z.object({
  mealType: z.enum(['breakfast', 'lunch', 'dinner']),
  fasted: z.boolean(),
});

export function registerDaysRoutes(routes: RouteRegistrar, days: DaysService): void {
  /** One evening's answer about the day that is ending. */
  routes.authenticated(
    'POST',
    '/days/hunger',
    async ({ userId, body }) => {
      const parsed = hungerSchema.safeParse(body);
      if (!parsed.success) throw new BadRequestException('invalid_body');
      await days.setHunger(userId, parsed.data.level);
    },
    { body: true, status: 204 },
  );

  /** A meal of that day said to have been skipped, or taken back. */
  routes.authenticated(
    'POST',
    '/days/:date/fasted',
    async ({ userId, param, body }) => {
      const date = param('date');
      const parsed = fastedSchema.safeParse(body);
      if (!isoDateSchema.safeParse(date).success || !parsed.success)
        throw new BadRequestException('invalid_body');
      await days.setFasted(userId, date, parsed.data.mealType, parsed.data.fasted);
    },
    { body: true, status: 204 },
  );

  /**
   * The journal beyond today, newest first. Paged rather than by day so
   * scrolling back does not mean one request per empty day.
   */
  routes.authenticated('GET', '/days', ({ userId, query: searchParam }) => {
    const before = searchParam('before');
    const limit = searchParam('limit');
    const query = searchParam('q');
    const cursor = before === undefined ? undefined : new Date(before);
    if (cursor !== undefined && Number.isNaN(cursor.getTime())) {
      throw new BadRequestException('invalid_cursor');
    }

    return days.history(userId, {
      before: cursor,
      limit: Math.min(100, Math.max(10, Number(limit ?? '30') || 30)),
      query: query === undefined || query.trim().length < 2 ? undefined : query.trim(),
    });
  });

  routes.authenticated('GET', '/days/:date', ({ userId, param }) => {
    const date = param('date');
    if (!isoDateSchema.safeParse(date).success) {
      throw new BadRequestException('invalid_date');
    }
    return days.getDay(userId, date);
  });
}
