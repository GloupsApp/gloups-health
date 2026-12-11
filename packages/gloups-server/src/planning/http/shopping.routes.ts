import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../../http/api';
import { NotFound } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { Shopping } from '../application/shopping';
import type { PlannedMealNotFound, ShoppingItemNotFound } from '../domain/errors';

function plannedNotFound<A, R>(effect: Effect.Effect<A, PlannedMealNotFound, R>) {
  return Effect.mapError(effect, () => NotFound.make({ message: 'planned_not_found' }));
}

function itemNotFound<A, R>(effect: Effect.Effect<A, ShoppingItemNotFound, R>) {
  return Effect.mapError(effect, () => NotFound.make({ message: 'item_not_found' }));
}

export const shoppingRoutes = HttpApiBuilder.group(
  GloupsApi,
  'shopping',
  Effect.fnUntraced(function* (handlers) {
    const shopping = yield* Shopping;

    return (
      handlers
        .handle('list', () =>
          CurrentUser.use((userId) => Effect.map(shopping.list(userId), (items) => ({ items }))),
        )
        .handle('add', ({ payload }) => CurrentUser.use((userId) => shopping.add(userId, payload)))
        /** Everything a planned meal needs, in one gesture. */
        .handle('addPlanned', ({ params }) =>
          CurrentUser.use((userId) =>
            shopping.addFromPlanned(userId, params.id).pipe(
              plannedNotFound,
              Effect.map((items) => ({ items })),
            ),
          ),
        )
        .handle('check', ({ params, payload }) =>
          CurrentUser.use((userId) => shopping.check(userId, params.id, payload.checked).pipe(itemNotFound)),
        )
        .handle('remove', ({ params }) =>
          CurrentUser.use((userId) => shopping.remove(userId, params.id).pipe(itemNotFound)),
        )
        /** The whole list, or only what has been ticked. */
        .handle('clear', ({ query }) =>
          CurrentUser.use((userId) => shopping.clear(userId, query.only === 'checked')),
        )
    );
  }),
);
