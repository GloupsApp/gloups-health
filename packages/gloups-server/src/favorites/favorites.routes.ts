import { Effect } from 'effect';
import { BadRequestException } from '../http/errors';
import { z } from 'zod';
import { favoriteLineSchema } from '@mioum/contracts';
import type { FavoritesService } from './favorites.service';
import type { RouteRegistrar } from '../http/router';

const retouchSchema = z
  .object({
    title: z.string().min(1).max(80).optional(),
    items: z.array(favoriteLineSchema).min(1).max(20).optional(),
  })
  .refine((patch) => patch.title !== undefined || patch.items !== undefined, {
    message: 'empty_patch',
  });

const pinSchema = z.object({
  mealId: z.string().min(1),
  /** Given to pin one food of that meal rather than the whole meal. */
  itemId: z.string().min(1).optional(),
});

export function registerFavoritesRoutes(routes: RouteRegistrar, favorites: FavoritesService): void {
  routes.authenticated('GET', '/favorites', ({ userId }) => {
    return favorites.list(userId);
  });

  routes.authenticated(
    'POST',
    '/favorites',
    ({ userId, body }) => {
      const parsed = pinSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return favorites.pin(userId, parsed.data);
    },
    { body: true },
  );

  routes.authenticated(
    'PATCH',
    '/favorites/:id',
    ({ userId, param, body }) => {
      const id = param('id');
      const parsed = retouchSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return favorites.retouch(userId, id, parsed.data);
    },
    { body: true },
  );

  routes.authenticated(
    'POST',
    '/favorites/:id/used',
    ({ userId, param }) =>
      Effect.gen(function* () {
        const id = param('id');
        yield* favorites.used(userId, id);
      }),
    { status: 204 },
  );

  routes.authenticated(
    'DELETE',
    '/favorites/:id',
    ({ userId, param }) =>
      Effect.gen(function* () {
        const id = param('id');
        yield* favorites.unpin(userId, id);
      }),
    { status: 204 },
  );

  routes.authenticated('GET', '/foods', ({ userId, query: searchParam }) => {
    const query = searchParam('q');
    const needle = query?.trim() ?? '';
    return favorites.foods(userId, needle.length < 2 ? undefined : needle);
  });
}
