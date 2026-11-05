import { Effect } from 'effect';
import { BadRequestException } from '../../http/errors';
import { UserId } from '../../shared/domain/user-id';
import type { Days } from '../application/days';
import { hungerLevelSchema, isoDateSchema } from '@gloups/contracts';
import { z } from 'zod';
import type { RouteRegistrar } from '../../http/router';

const hungerSchema = z.object({ level: hungerLevelSchema });

/** A snack is never missed: only a meal can be said to be skipped. */
const fastedSchema = z.object({
  mealType: z.enum(['breakfast', 'lunch', 'dinner']),
  fasted: z.boolean(),
});

export function registerDaysRoutes(routes: RouteRegistrar, days: Days['Service']): void {
  /** One evening's answer about the day that is ending. */
  routes.authenticated(
    'POST',
    '/days/hunger',
    ({ userId, body }) =>
      Effect.gen(function* () {
        const parsed = hungerSchema.safeParse(body);
        if (!parsed.success) return yield* Effect.fail(new BadRequestException('invalid_body'));
        yield* days.setHunger(UserId.make(userId), parsed.data.level);
      }),
    { body: true, status: 204 },
  );

  /** A meal of that day said to have been skipped, or taken back. */
  routes.authenticated(
    'POST',
    '/days/:date/fasted',
    ({ userId, param, body }) =>
      Effect.gen(function* () {
        const date = param('date');
        const parsed = fastedSchema.safeParse(body);
        if (!isoDateSchema.safeParse(date).success || !parsed.success)
          return yield* Effect.fail(new BadRequestException('invalid_body'));
        yield* days.setFasted(UserId.make(userId), date, parsed.data.mealType, parsed.data.fasted);
      }),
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
      return Effect.fail(new BadRequestException('invalid_cursor'));
    }

    return days.history(UserId.make(userId), {
      before: cursor,
      limit: Math.min(100, Math.max(10, Number(limit ?? '30') || 30)),
      query: query === undefined || query.trim().length < 2 ? undefined : query.trim(),
    });
  });

  routes.authenticated('GET', '/days/:date', ({ userId, param }) => {
    const date = param('date');
    if (!isoDateSchema.safeParse(date).success) {
      return Effect.fail(new BadRequestException('invalid_date'));
    }
    return days.getDay(UserId.make(userId), date);
  });
}
