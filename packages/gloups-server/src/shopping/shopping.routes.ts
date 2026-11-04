import { Effect } from 'effect';
import { BadRequestException } from '../http/errors';
import { shoppingInputSchema } from '@mioum/contracts';
import { z } from 'zod';
import type { ShoppingService } from './shopping.service';
import type { RouteRegistrar } from '../http/router';

const checkSchema = z.object({ checked: z.boolean() });

export function registerShoppingRoutes(routes: RouteRegistrar, shopping: ShoppingService): void {
  routes.authenticated('GET', '/shopping', ({ userId }) =>
    Effect.gen(function* () {
      return { items: yield* shopping.list(userId) };
    }),
  );

  routes.authenticated(
    'POST',
    '/shopping',
    ({ userId, body }) => {
      const parsed = shoppingInputSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return shopping.add(userId, parsed.data);
    },
    { body: true },
  );

  /** Everything a planned meal needs, in one gesture. */
  routes.authenticated('POST', '/shopping/planned/:id', ({ userId, param }) =>
    Effect.gen(function* () {
      const id = param('id');
      return { items: yield* shopping.addFromPlanned(userId, id) };
    }),
  );

  routes.authenticated(
    'PATCH',
    '/shopping/:id',
    ({ userId, param, body }) => {
      const id = param('id');
      const parsed = checkSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return shopping.check(userId, id, parsed.data.checked);
    },
    { body: true },
  );

  routes.authenticated(
    'DELETE',
    '/shopping/:id',
    ({ userId, param }) =>
      Effect.gen(function* () {
        const id = param('id');
        yield* shopping.remove(userId, id);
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
        yield* shopping.clear(userId, only === 'checked');
      }),
    { status: 204 },
  );
}
