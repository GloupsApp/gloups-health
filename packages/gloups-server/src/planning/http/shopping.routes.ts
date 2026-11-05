import { Effect } from 'effect';
import { HttpApiBuilder } from 'effect/http-api';
import { GloupsApi } from '../../http/api';
import { NotFoundException } from '../../http/errors';
import { CurrentUser } from '../../http/middleware';
import { created, ok } from '../../http/request';
import type { Shopping } from '../application/shopping';
import type { PlannedMealNotFound, ShoppingItemNotFound } from '../domain/errors';

function plannedNotFound<A, R>(effect: Effect.Effect<A, PlannedMealNotFound, R>) {
  return Effect.mapError(effect, () => new NotFoundException('planned_not_found'));
}

function itemNotFound<A, R>(effect: Effect.Effect<A, ShoppingItemNotFound, R>) {
  return Effect.mapError(effect, () => new NotFoundException('item_not_found'));
}

export function shoppingRoutes(shopping: Shopping['Service']) {
  return HttpApiBuilder.group(GloupsApi, 'shopping', (handlers) =>
    handlers
      .handle('list', () =>
        CurrentUser.use((userId) => Effect.map(shopping.list(userId), (items) => ({ items }))).pipe(ok),
      )
      .handle('add', ({ payload }) => CurrentUser.use((userId) => shopping.add(userId, payload)).pipe(created))
      /** Everything a planned meal needs, in one gesture. */
      .handle('addPlanned', ({ params }) =>
        CurrentUser.use((userId) =>
          shopping.addFromPlanned(userId, params.id).pipe(
            plannedNotFound,
            Effect.map((items) => ({ items })),
          ),
        ).pipe(created),
      )
      .handle('check', ({ params, payload }) =>
        CurrentUser.use((userId) => shopping.check(userId, params.id, payload.checked).pipe(itemNotFound)).pipe(ok),
      )
      .handle('remove', ({ params }) =>
        CurrentUser.use((userId) => shopping.remove(userId, params.id).pipe(itemNotFound)),
      )
      /** The whole list, or only what has been ticked. */
      .handle('clear', ({ query }) =>
        CurrentUser.use((userId) => shopping.clear(userId, query.only === 'checked')),
      ),
  );
}
