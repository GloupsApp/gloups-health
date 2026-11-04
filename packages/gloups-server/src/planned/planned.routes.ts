import { Effect } from 'effect';
import { BadRequestException } from '../http/errors';
import { isoDateSchema, plannedFromMealSchema, plannedMealInputSchema } from '@mioum/contracts';
import type { PlannedService } from './planned.service';
import type { RouteRegistrar } from '../http/router';

export function registerPlannedRoutes(routes: RouteRegistrar, planned: PlannedService): void {
  routes.authenticated('GET', '/planned', ({ userId, query: searchParam }) =>
    Effect.gen(function* () {
      const from = searchParam('from');
      const to = searchParam('to');
      if (
        from === undefined ||
        to === undefined ||
        !isoDateSchema.safeParse(from).success ||
        !isoDateSchema.safeParse(to).success
      ) {
        return yield* Effect.fail(new BadRequestException('invalid_range'));
      }
      return { planned: yield* planned.list(userId, from, to) };
    }),
  );

  /** Either the figures themselves, or a meal already eaten to copy them from. */
  routes.authenticated(
    'POST',
    '/planned',
    ({ userId, body }) => {
      const fromMeal = plannedFromMealSchema.safeParse(body);
      if (fromMeal.success && isoDateSchema.safeParse(fromMeal.data.date).success) {
        return planned.planFromMeal(userId, fromMeal.data);
      }

      const parsed = plannedMealInputSchema.safeParse(body);
      if (!parsed.success || !isoDateSchema.safeParse(parsed.data.date).success) {
        return Effect.fail(new BadRequestException('invalid_body'));
      }
      return planned.plan(userId, parsed.data);
    },
    { body: true },
  );

  /** Starts the days asked for over: nothing planned and not yet eaten is left. */
  routes.authenticated(
    'DELETE',
    '/planned',
    ({ userId, query: searchParam }) =>
      Effect.gen(function* () {
        const from = searchParam('from');
        const to = searchParam('to');
        if (
          from === undefined ||
          to === undefined ||
          !isoDateSchema.safeParse(from).success ||
          !isoDateSchema.safeParse(to).success
        ) {
          return yield* Effect.fail(new BadRequestException('invalid_range'));
        }
        yield* planned.clear(userId, from, to);
      }),
    { status: 204 },
  );

  routes.authenticated(
    'DELETE',
    '/planned/:id',
    ({ userId, param }) =>
      Effect.gen(function* () {
        const id = param('id');
        yield* planned.remove(userId, id);
      }),
    { status: 204 },
  );

  /** Cooked and eaten: the plan turns into a meal of the journal. */
  routes.authenticated('POST', '/planned/:id/eaten', ({ userId, param }) => {
    const id = param('id');
    return planned.eaten(userId, id);
  });
}
