import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { isoDateSchema, plannedFromMealSchema, plannedMealInputSchema, safeParse } from '@gloups/contracts';
import { GloupsApi } from '../../http/api';
import { BadRequest, NotFound } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { Planning } from '../application/planning';
import type { PlannedMealNotFound, SourceMealNotFound } from '../domain/errors';

/** The one place a planning failure takes on an HTTP shape. */
function plannedNotFound<A, R>(effect: Effect.Effect<A, PlannedMealNotFound, R>) {
  return Effect.mapError(effect, () => NotFound.make({ message: 'planned_not_found' }));
}

function sourceNotFound<A, R>(effect: Effect.Effect<A, SourceMealNotFound, R>) {
  return Effect.mapError(effect, () => NotFound.make({ message: 'meal_not_found' }));
}

function readRange(query: { readonly from?: string | undefined; readonly to?: string | undefined }) {
  const { from, to } = query;
  if (
    from === undefined ||
    to === undefined ||
    !safeParse(isoDateSchema, from).success ||
    !safeParse(isoDateSchema, to).success
  ) {
    return Effect.fail(BadRequest.make({ message: 'invalid_range' }));
  }
  return Effect.succeed({ from, to });
}

export const plannedRoutes = HttpApiBuilder.group(
  GloupsApi,
  'planned',
  Effect.fnUntraced(function* (handlers) {
    const planned = yield* Planning;

    return (
      handlers
        .handle('list', ({ query }) =>
          CurrentUser.use((userId) =>
            Effect.gen(function* () {
              const { from, to } = yield* readRange(query);
              return { planned: yield* planned.list(userId, from, to) };
            }),
          ),
        )
        /** Either the figures themselves, or a meal already eaten to copy them from. */
        .handle('plan', ({ payload }) =>
          Effect.gen(function* () {
            const userId = yield* CurrentUser;
            const fromMeal = safeParse(plannedFromMealSchema, payload);
            if (fromMeal.success && safeParse(isoDateSchema, fromMeal.data.date).success) {
              return yield* planned.planFromMeal(userId, fromMeal.data).pipe(sourceNotFound);
            }

            const parsed = safeParse(plannedMealInputSchema, payload);
            if (!parsed.success || !safeParse(isoDateSchema, parsed.data.date).success) {
              return yield* BadRequest.make({ message: 'invalid_body' });
            }
            return yield* planned.plan(userId, parsed.data);
          }),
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
          CurrentUser.use((userId) => planned.eaten(userId, params.id).pipe(plannedNotFound)),
        )
    );
  }),
);
