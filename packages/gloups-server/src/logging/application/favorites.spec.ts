import { beforeEach, describe, expect, it } from 'bun:test';
import type { Favorite } from '@gloups/contracts';
import { Effect, Layer } from 'effect';
import { UserId } from '../../shared/domain/user-id';
import { FavoriteNotFound, ItemNotFound, MealNotFound } from '../domain/errors';
import { FavoriteId, type PinnableMeal } from '../domain/favorite';
import { FavoriteStore } from './favorite-store';
import { Favorites } from './favorites';

const user = UserId.make('user-1');
const id = FavoriteId.make('fav-1');
const existing: Favorite = {
  id,
  kind: 'food',
  title: 'Riz',
  totalKcal: 100,
  sourceMealId: null,
  sourceItemId: null,
  items: [
    {
      name: 'Riz',
      quantity: 1,
      unit: 'portion',
      grams: null,
      hidden: false,
      kcal: 100,
      proteinG: 2,
      carbG: 22,
      fatG: 0,
      fiberG: 1,
      alcoholG: 0,
    },
  ],
};

let meal: PinnableMeal | undefined;
let found: Favorite | undefined;
let exists: boolean;
let updates: { title: string; totalKcal: number }[];

const memory = Layer.succeed(
  FavoriteStore,
  FavoriteStore.of({
    list: () => Effect.succeed([]),
    meal: () => Effect.sync(() => meal),
    add: () => Effect.succeed(existing),
    find: () => Effect.sync(() => found),
    update: (_, __, patch) =>
      Effect.sync(() => {
        updates.push(patch);
        return existing;
      }),
    remove: () => Effect.sync(() => exists),
    countUse: () => Effect.sync(() => exists),
    pinnedFoods: () => Effect.succeed([]),
    recentLines: () => Effect.succeed([]),
  }),
);

const run = <A, E>(use: (favorites: Favorites['Service']) => Effect.Effect<A, E>) =>
  Effect.runPromise(
    Effect.service(Favorites).pipe(
      Effect.flatMap(use),
      Effect.provide(Favorites.layer.pipe(Layer.provide(memory))),
    ),
  );

beforeEach(() => {
  meal = { id: 'meal-1', title: 'Déjeuner', items: [] };
  found = existing;
  exists = true;
  updates = [];
});

describe('Favorites', () => {
  it('refuses to pin from a meal it cannot find', async () => {
    meal = undefined;

    expect(await run((favorites) => Effect.flip(favorites.pin(user, { mealId: 'x' })))).toBeInstanceOf(MealNotFound);
  });

  it('refuses to pin a food not on the meal', async () => {
    const error = await run((favorites) => Effect.flip(favorites.pin(user, { mealId: 'x', itemId: 'y' })));

    expect(error).toBeInstanceOf(ItemNotFound);
  });

  it('keeps the lines when only the name changes', async () => {
    await run((favorites) => favorites.retouch(user, id, { title: 'Riz cuit' }));

    expect(updates).toEqual([expect.objectContaining({ title: 'Riz cuit', totalKcal: 100 })]);
  });

  it('refuses to edit, unpin, or count a favourite it cannot find', async () => {
    found = undefined;
    exists = false;

    expect(await run((favorites) => Effect.flip(favorites.retouch(user, id, {})))).toBeInstanceOf(FavoriteNotFound);
    expect(await run((favorites) => Effect.flip(favorites.unpin(user, id)))).toBeInstanceOf(FavoriteNotFound);
    expect(await run((favorites) => Effect.flip(favorites.used(user, id)))).toBeInstanceOf(FavoriteNotFound);
  });
});
