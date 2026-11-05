import { Effect } from 'effect';
import { BadRequestException, NotFoundException } from '../../http/errors';
import { z } from 'zod';
import { favoriteLineSchema } from '@gloups/contracts';
import type { RouteRegistrar } from '../../http/router';
import { UserId } from '../../shared/domain/user-id';
import type { Favorites } from '../application/favorites';
import type { FavoriteNotFound, ItemNotFound, MealNotFound } from '../domain/errors';
import { FavoriteId } from '../domain/favorite';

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

const CODE = {
  FavoriteNotFound: 'favorite_not_found',
  ItemNotFound: 'item_not_found',
  MealNotFound: 'meal_not_found',
} as const;

/** The one place a favourite failure takes on an HTTP shape. */
function httpFailure(error: FavoriteNotFound | ItemNotFound | MealNotFound) {
  return new NotFoundException(CODE[error._tag]);
}

export function registerFavoritesRoutes(routes: RouteRegistrar, favorites: Favorites['Service']): void {
  routes.authenticated('GET', '/favorites', ({ userId }) => {
    return favorites.list(UserId.make(userId));
  });

  routes.authenticated(
    'POST',
    '/favorites',
    ({ userId, body }) => {
      const parsed = pinSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return favorites.pin(UserId.make(userId), parsed.data).pipe(Effect.mapError(httpFailure));
    },
    { body: true },
  );

  routes.authenticated(
    'PATCH',
    '/favorites/:id',
    ({ userId, param, body }) => {
      const id = FavoriteId.make(param('id'));
      const parsed = retouchSchema.safeParse(body);
      if (!parsed.success) return Effect.fail(new BadRequestException('invalid_body'));
      return favorites.retouch(UserId.make(userId), id, parsed.data).pipe(Effect.mapError(httpFailure));
    },
    { body: true },
  );

  routes.authenticated(
    'POST',
    '/favorites/:id/used',
    ({ userId, param }) =>
      Effect.gen(function* () {
        const id = FavoriteId.make(param('id'));
        yield* favorites.used(UserId.make(userId), id).pipe(Effect.mapError(httpFailure));
      }),
    { status: 204 },
  );

  routes.authenticated(
    'DELETE',
    '/favorites/:id',
    ({ userId, param }) =>
      Effect.gen(function* () {
        const id = FavoriteId.make(param('id'));
        yield* favorites.unpin(UserId.make(userId), id).pipe(Effect.mapError(httpFailure));
      }),
    { status: 204 },
  );

  routes.authenticated('GET', '/foods', ({ userId, query: searchParam }) => {
    const query = searchParam('q');
    const needle = query?.trim() ?? '';
    return favorites.foods(UserId.make(userId), needle.length < 2 ? undefined : needle);
  });
}
