import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Effect from 'effect/Effect';
import * as Option from 'effect/Option';

import { isPersonId, mustOwn } from '../owned.ts';
import { PersonId } from '../Person.id.ts';
import { FavoriteNotFound } from './FavoriteNotFound.rejection.ts';
import { FavoritesState, foldFavorites, isPinned, MAX_FAVORITES, nothingPinned } from './Favorites.state.ts';
import { FavoritePinned, PinFavorite, TooManyFavorites } from './PinFavorite.command.ts';
import { FavoriteRetouched, RetouchFavorite } from './RetouchFavorite.command.ts';
import { FavoriteUnpinned, UnpinFavorite } from './UnpinFavorite.command.ts';
import { FavoriteUsed, UseFavorite } from './UseFavorite.command.ts';

/** The meals and foods a person pinned, to log or add again in one tap. */
export class Favorites extends Domain.Aggregate('Favorites', {
  id: PersonId,
  state: FavoritesState,
  initial: nothingPinned,
  commands: [PinFavorite, RetouchFavorite, UnpinFavorite, UseFavorite],
  keyOf: (command) => command.person,
  invariants: {
    AFavoriteIsThereOnce: ({ favorites }) =>
      Arr.every(favorites, (one, at) => !isPinned({ favorites: Arr.take(favorites, at), favoriteId: one.id })),
  },
  transitions: {
    AListIsNeverPinnedPastItsLimit: ({ after, before }) =>
      after.favorites.length <= before.favorites.length || after.favorites.length <= MAX_FAVORITES,
  },
  decide: {
    PinFavorite: Effect.fn(function* ({ favorites }, { favorite, person }) {
      yield* mustOwn(person, isPersonId);
      if (isPinned({ favorites, favoriteId: favorite.id })) return [];
      if (favorites.length >= MAX_FAVORITES) return yield* TooManyFavorites.make();
      return [FavoritePinned.make({ favorite })];
    }),
    RetouchFavorite: Effect.fn(function* ({ favorites }, { favoriteId, items, person, title }) {
      yield* mustOwn(person, isPersonId);
      const favorite = Option.getOrNull(Arr.findFirst(favorites, (one) => one.id === favoriteId));
      if (favorite === null) return yield* FavoriteNotFound.make();
      if (title === undefined && items === undefined) return [];
      return [FavoriteRetouched.make({ favoriteId, title: title ?? favorite.title, items: items ?? favorite.items })];
    }),
    UnpinFavorite: Effect.fn(function* ({ favorites }, { favoriteId, person }) {
      yield* mustOwn(person, isPersonId);
      // Unpinned on another phone already: the outcome wanted.
      return isPinned({ favorites, favoriteId }) ? [FavoriteUnpinned.make({ favoriteId })] : [];
    }),
    UseFavorite: Effect.fn(function* ({ favorites }, { favoriteId, person }) {
      yield* mustOwn(person, isPersonId);
      // The meal is logged all the same: there is nothing left to count it on.
      return isPinned({ favorites, favoriteId }) ? [FavoriteUsed.make({ favoriteId })] : [];
    }),
  },
  evolve: foldFavorites,
}) {}
