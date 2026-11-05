import { Effect } from 'effect';
import { BadRequestException, NotFoundException } from '../../http/errors';
import { isoDateSchema, plannedFromMealSchema, plannedMealInputSchema } from '@gloups/contracts';
import type { RouteRegistrar } from '../../http/router';
import { UserId } from '../../shared/domain/user-id';
import type { Planning } from '../application/planning';
import type { PlannedMealNotFound, SourceMealNotFound } from '../domain/errors';
import { PlannedMealId } from '../domain/planned-meal';

/** The one place a planning failure takes on an HTTP shape. */
function plannedNotFound<A, R>(effect: Effect.Effect<A, PlannedMealNotFound, R>) {
  return Effect.mapError(effect, () => new NotFoundException('planned_not_found'));
}

function sourceNotFound<A, R>(effect: Effect.Effect<A, SourceMealNotFound, R>) {
  return Effect.mapError(effect, () => new NotFoundException('meal_not_found'));
}

export function registerPlanningRoutes(routes: RouteRegistrar, planned: Planning['Service']): void {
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
      return { planned: yield* planned.list(UserId.make(userId), from, to) };
    }),
  );

  /** Either the figures themselves, or a meal already eaten to copy them from. */
  routes.authenticated(
    'POST',
    '/planned',
    ({ userId, body }) => {
      const fromMeal = plannedFromMealSchema.safeParse(body);
      if (fromMeal.success && isoDateSchema.safeParse(fromMeal.data.date).success) {
        return planned
          .planFromMeal(UserId.make(userId), fromMeal.data)
          .pipe(sourceNotFound);
      }

      const parsed = plannedMealInputSchema.safeParse(body);
      if (!parsed.success || !isoDateSchema.safeParse(parsed.data.date).success) {
        return Effect.fail(new BadRequestException('invalid_body'));
      }
      return planned.plan(UserId.make(userId), parsed.data);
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
        yield* planned.clear(UserId.make(userId), from, to);
      }),
    { status: 204 },
  );

  routes.authenticated(
    'DELETE',
    '/planned/:id',
    ({ userId, param }) =>
      Effect.gen(function* () {
        const id = PlannedMealId.make(param('id'));
        yield* planned.remove(UserId.make(userId), id).pipe(plannedNotFound);
      }),
    { status: 204 },
  );

  /** Cooked and eaten: the plan turns into a meal of the journal. */
  routes.authenticated('POST', '/planned/:id/eaten', ({ userId, param }) => {
    const id = PlannedMealId.make(param('id'));
    return planned.eaten(UserId.make(userId), id).pipe(plannedNotFound);
  });
}
