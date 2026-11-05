import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import {
  isoDateSchema,
  plannedFromMealSchema,
  plannedMealInputSchema,
  safeParse,
} from '@gloups/contracts';
import { GloupsApi } from '../../http/api';
import { BadRequestException, NotFoundException } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { created, ok } from '../../http/request';
import type { Planning } from '../application/planning';
import type { PlannedMealNotFound, SourceMealNotFound } from '../domain/errors';

/** The one place a planning failure takes on an HTTP shape. */
function plannedNotFound<A, R>(effect: Effect.Effect<A, PlannedMealNotFound, R>) {
  return Effect.mapError(effect, () => new NotFoundException('planned_not_found'));
}

function sourceNotFound<A, R>(effect: Effect.Effect<A, SourceMealNotFound, R>) {
  return Effect.mapError(effect, () => new NotFoundException('meal_not_found'));
}

function readRange(query: { readonly from?: string | undefined; readonly to?: string | undefined }) {
  const { from, to } = query;
  if (
    from === undefined ||
    to === undefined ||
    !safeParse(isoDateSchema, from).success ||
    !safeParse(isoDateSchema, to).success
  ) {
    return Effect.fail(new BadRequestException('invalid_range'));
  }
  return Effect.succeed({ from, to });
}

export function plannedRoutes(planned: Planning['Service']) {
  return HttpApiBuilder.group(GloupsApi, 'planned', (handlers) =>
    handlers
      .handle('list', ({ query }) =>
        CurrentUser.use((userId) =>
          Effect.gen(function* () {
            const { from, to } = yield* readRange(query);
            return { planned: yield* planned.list(userId, from, to) };
          }),
        ).pipe(ok),
      )
      /** Either the figures themselves, or a meal already eaten to copy them from. */
      .handle('plan', ({ payload }) =>
        CurrentUser.use((userId) => {
          const fromMeal = safeParse(plannedFromMealSchema, payload);
          if (fromMeal.success && safeParse(isoDateSchema, fromMeal.data.date).success) {
            return planned.planFromMeal(userId, fromMeal.data).pipe(sourceNotFound);
          }

          const parsed = safeParse(plannedMealInputSchema, payload);
          if (!parsed.success || !safeParse(isoDateSchema, parsed.data.date).success) {
            return Effect.fail(new BadRequestException('invalid_body'));
          }
          return planned.plan(userId, parsed.data);
        }).pipe(created),
      )
      /** Starts the days asked for over: nothing planned and not yet eaten is left. */
      .handle('clear', ({ query }) =>
        CurrentUser.use((userId) =>
          Effect.gen(function* () {
            const { from, to } = yield* readRange(query);
            yield* planned.clear(userId, from, to);
          }),
        ),
      )
      .handle('remove', ({ params }) =>
        CurrentUser.use((userId) => planned.remove(userId, params.id).pipe(plannedNotFound)),
      )
      /** Cooked and eaten: the plan turns into a meal of the journal. */
      .handle('eaten', ({ params }) =>
        CurrentUser.use((userId) => planned.eaten(userId, params.id).pipe(plannedNotFound)).pipe(created),
      ),
  );
}
