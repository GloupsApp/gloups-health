import { Story } from '@alchemy.run/domain/Story';
import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';

import { Day } from '../src/Day/Day.aggregate.ts';
import { MealRemoved, RemoveMeal } from '../src/Day/RemoveMeal.command.ts';
import { FavoriteList } from '../src/Kitchen/FavoriteList.view.ts';
import { FavoriteNotFound } from '../src/Kitchen/FavoriteNotFound.rejection.ts';
import { Favorites } from '../src/Kitchen/Favorites.aggregate.ts';
import { byUse, MAX_FAVORITES } from '../src/Kitchen/Favorites.state.ts';
import { FavoritePinned, PinFavorite, TooManyFavorites } from '../src/Kitchen/PinFavorite.command.ts';
import { FavoriteRetouched, RetouchFavorite } from '../src/Kitchen/RetouchFavorite.command.ts';
import { FavoriteUnpinned, UnpinFavorite } from '../src/Kitchen/UnpinFavorite.command.ts';
import { FavoriteUsed, UseFavorite } from '../src/Kitchen/UseFavorite.command.ts';
import { NotYours } from '../src/NotYours.rejection.ts';
import { type Favorite, favoriteKcal, foodSuggestions, snapshot } from '../src/rules/favorite.ts';
import { asAlex, asSam, day, lunch, lunchLogged, monday, sam } from './Day.fixtures.ts';
import { now, story } from './Kitchen.fixtures.ts';

const favorites = Favorites.ref(sam);
const pinned = (id: string, itemId: string | null = null): Favorite => {
  const copy = snapshot(lunchLogged.meal, itemId);
  if (copy === null) throw new RangeError('the lunch has no such food');
  return { ...copy, id };
};
const whole = pinned('f-1');
const riceOnly = pinned('f-2', 'm-1.0');

describe('favourites', () => {
  it.effect('pin a whole meal or one of its foods, once, and outlive it', () =>
    story(
      asSam,
      Story.given(Day.ref(monday), lunchLogged),
      Story.when(PinFavorite.make({ person: sam, favorite: whole })),
      Story.when(PinFavorite.make({ person: sam, favorite: whole })),
      Story.when(PinFavorite.make({ person: sam, favorite: riceOnly })),
      Story.then(favorites, FavoritePinned.make({ favorite: whole }), FavoritePinned.make({ favorite: riceOnly })),
      Story.when(RemoveMeal.make({ day: monday, mealId: lunch.id })),
      Story.then(day, MealRemoved.make({ mealId: lunch.id, photos: lunch.photos, unread: [] })),
      Story.view(FavoriteList, favorites, (list) => {
        expect(list.favorites).toMatchObject([
          { kind: 'meal', title: 'Rice and chicken', sourceMealId: 'm-1', sourceItemId: null },
          { kind: 'food', title: 'Rice', sourceMealId: 'm-1', sourceItemId: 'm-1.0' },
        ]);
        expect(Arr.map(list.favorites, ({ items }) => favoriteKcal(items))).toEqual([310, 180]);
      }),
    ),
  );

  it.effect('are listed by use, then the latest pinned first, and offered before what was eaten lately', () =>
    story(
      asSam,
      Story.clock(now),
      Story.when(PinFavorite.make({ person: sam, favorite: whole })),
      Story.advance('1 minute'),
      Story.when(PinFavorite.make({ person: sam, favorite: riceOnly })),
      Story.advance('1 minute'),
      Story.when(PinFavorite.make({ person: sam, favorite: pinned('f-3', 'm-1.1') })),
      Story.when(UseFavorite.make({ person: sam, favoriteId: 'f-2' })),
      Story.then(
        favorites,
        FavoritePinned.make({ favorite: whole }),
        FavoritePinned.make({ favorite: riceOnly }),
        FavoritePinned.make({ favorite: pinned('f-3', 'm-1.1') }),
        FavoriteUsed.make({ favoriteId: 'f-2' }),
      ),
      Story.view(FavoriteList, favorites, (list) => {
        const sorted = byUse(list.favorites);
        expect(Arr.map(sorted, ({ id }) => id)).toEqual(['f-2', 'f-3', 'f-1']);
        const offered = foodSuggestions({ pinned: sorted, recent: lunchLogged.meal.items, query: '' });
        expect(Arr.map(offered, ({ favoriteId, name }) => [name, favoriteId])).toEqual([
          ['Rice', 'f-2'],
          ['Chicken', 'f-3'],
        ]);
      }),
    ),
  );

  it.effect('take a new name, or fewer foods', () =>
    story(
      asSam,
      Story.given(favorites, FavoritePinned.make({ favorite: whole })),
      Story.when(RetouchFavorite.make({ person: sam, favoriteId: 'f-1', title: 'My lunch' })),
      Story.when(RetouchFavorite.make({ person: sam, favoriteId: 'f-1', items: riceOnly.items })),
      Story.when(RetouchFavorite.make({ person: sam, favoriteId: 'f-1' })),
      Story.then(
        favorites,
        FavoriteRetouched.make({ favoriteId: 'f-1', title: 'My lunch', items: whole.items }),
        FavoriteRetouched.make({ favoriteId: 'f-1', title: 'My lunch', items: riceOnly.items }),
      ),
    ),
  );

  it.effect('count their uses, and go when they are unpinned', () =>
    story(
      asSam,
      Story.given(favorites, FavoritePinned.make({ favorite: whole })),
      Story.when(UseFavorite.make({ person: sam, favoriteId: 'f-1' })),
      Story.when(UnpinFavorite.make({ person: sam, favoriteId: 'f-1' })),
      Story.then(favorites, FavoriteUsed.make({ favoriteId: 'f-1' }), FavoriteUnpinned.make({ favoriteId: 'f-1' })),
      // Unpinned on another phone too: gone, as they wanted, and nothing is left to count on.
      Story.when(UnpinFavorite.make({ person: sam, favoriteId: 'f-1' })),
      Story.when(UseFavorite.make({ person: sam, favoriteId: 'f-1' })),
      Story.then(favorites),
      Story.when(RetouchFavorite.make({ person: sam, favoriteId: 'f-1', title: 'Gone' })),
      Story.rejected(FavoriteNotFound.make()),
    ),
  );

  it.effect('stop at two hundred', () =>
    story(
      asSam,
      Story.given(
        favorites,
        ...Arr.makeBy(MAX_FAVORITES, (at) => FavoritePinned.make({ favorite: { ...riceOnly, id: `p-${at}` } })),
      ),
      Story.when(PinFavorite.make({ person: sam, favorite: whole })),
      Story.rejected(TooManyFavorites.make()),
      Story.when(PinFavorite.make({ person: sam, favorite: { ...riceOnly, id: 'p-7' } })),
      Story.then(favorites),
    ),
  );

  it.effect('belong to one person', () =>
    story(
      asAlex,
      ...Arr.flatMap(
        [
          PinFavorite.make({ person: sam, favorite: whole }),
          RetouchFavorite.make({ person: sam, favoriteId: 'f-1', title: 'Mine' }),
          UnpinFavorite.make({ person: sam, favoriteId: 'f-1' }),
          UseFavorite.make({ person: sam, favoriteId: 'f-1' }),
        ],
        (command) => [Story.when(command), Story.rejected(NotYours.make())],
      ),
    ),
  );
});
