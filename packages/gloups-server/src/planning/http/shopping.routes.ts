import { Effect } from 'effect';
import { BadRequestException, NotFoundException } from '../../http/errors';
import { shoppingInputSchema } from '@gloups/contracts';
import { z } from 'zod';
import type { RouteRegistrar } from '../../http/router';
import { UserId } from '../../shared/domain/user-id';
import type { Shopping } from '../application/shopping';
import type { PlannedMealNotFound, ShoppingItemNotFound } from '../domain/errors';
import { PlannedMealId } from '../domain/planned-meal';
import { ShoppingItemId } from '../domain/shopping';

const checkSchema = z.object({ checked: z.boolean() });

function plannedNotFound<A, R>(effect: Effect.Effect<A, PlannedMealNotFound, R>) {
  return Effect.mapError(effect, () => new NotFoundException('planned_not_found'));
}

function itemNotFound<A, R>(effect: Effect.Effect<A, ShoppingItemNotFound, R>) {
  return Effect.mapError(effect, () => new NotFoundException('item_not_found'));
}

export function registerShoppingRoutes(routes: RouteRegistrar, shopping: Shopping['Service']): void {
  routes.authenticated('GET', '/shopping', ({ userId }) =>
    Effect.gen(function* () {
      return { items: yield* shopping.list(UserId.make(userId)) };
    }),
  );

  routes.authenticated(
    'POST',
    '/shopping',
    ({ userId, body }) => {
      const parsed = shoppingInputSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return shopping.add(UserId.make(userId), parsed.data);
    },
    { body: true },
  );

  /** Everything a planned meal needs, in one gesture. */
  routes.authenticated('POST', '/shopping/planned/:id', ({ userId, param }) =>
    Effect.gen(function* () {
      const id = PlannedMealId.make(param('id'));
      return { items: yield* shopping.addFromPlanned(UserId.make(userId), id).pipe(plannedNotFound) };
    }),
  );

  routes.authenticated(
    'PATCH',
    '/shopping/:id',
    ({ userId, param, body }) => {
      const id = ShoppingItemId.make(param('id'));
      const parsed = checkSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return shopping.check(UserId.make(userId), id, parsed.data.checked).pipe(itemNotFound);
    },
    { body: true },
  );

  routes.authenticated(
    'DELETE',
    '/shopping/:id',
    ({ userId, param }) =>
      Effect.gen(function* () {
        const id = ShoppingItemId.make(param('id'));
        yield* shopping.remove(UserId.make(userId), id).pipe(itemNotFound);
      }),
    { status: 204 },
  );

  /** The whole list, or only what has been ticked. */
  routes.authenticated(
    'DELETE',
    '/shopping',
    ({ userId, query: searchParam }) =>
      Effect.gen(function* () {
        const only = searchParam('only');
        yield* shopping.clear(UserId.make(userId), only === 'checked');
      }),
    { status: 204 },
  );
}
