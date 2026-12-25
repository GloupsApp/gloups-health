import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';

import { Instant } from '../rules/calendar.ts';
import { Favorite } from '../rules/favorite.ts';
import type { FavoritePinned } from './PinFavorite.command.ts';
import type { FavoriteRetouched } from './RetouchFavorite.command.ts';
import type { FavoriteUnpinned } from './UnpinFavorite.command.ts';
import type { FavoriteUsed } from './UseFavorite.command.ts';

/** More would make one person's list slow to open, and nobody finds a meal among so many. */
export const MAX_FAVORITES = 200;

export const PinnedFavorite = Schema.Struct({ ...Favorite.fields, uses: Schema.Int, pinnedAt: Instant });
export type PinnedFavorite = typeof PinnedFavorite.Type;

/** What a person pinned, in the order it was pinned: a screen lists it with `byUse`. */
export const FavoritesState = Schema.Struct({ favorites: Schema.Array(PinnedFavorite) });
export type FavoritesState = typeof FavoritesState.Type;

export const nothingPinned: FavoritesState = { favorites: [] };

const mostUsed = Order.combine(
  Order.mapInput(Order.flip(Order.Number), (favorite: PinnedFavorite) => favorite.uses),
  Order.mapInput(Order.flip(Order.Number), (favorite: PinnedFavorite) => favorite.pinnedAt),
);

/** What someone reaches for most first, then what they pinned last. */
export function byUse(favorites: readonly PinnedFavorite[]): PinnedFavorite[] {
  return Arr.sort(favorites, mostUsed);
}

interface Named {
  readonly favorites: readonly PinnedFavorite[];
  readonly favoriteId: string;
}

export function isPinned({ favoriteId, favorites }: Named): boolean {
  return Arr.some(favorites, (favorite) => favorite.id === favoriteId);
}

function changed(
  { favorites }: FavoritesState,
  favoriteId: string,
  change: (favorite: PinnedFavorite) => PinnedFavorite,
): FavoritesState {
  return { favorites: Arr.map(favorites, (one) => (one.id === favoriteId ? change(one) : one)) };
}

/** One fold for the aggregate, its view, and the phone that predicts it. */
export const foldFavorites = {
  FavoritePinned: (
    { favorites }: FavoritesState,
    { favorite }: FavoritePinned,
    { at }: { readonly at: DateTime.Utc },
  ): FavoritesState => ({
    favorites: [...favorites, { ...favorite, uses: 0, pinnedAt: DateTime.toEpochMillis(at) }],
  }),
  FavoriteRetouched: (state: FavoritesState, { favoriteId, items, title }: FavoriteRetouched): FavoritesState =>
    changed(state, favoriteId, (favorite) => ({ ...favorite, title, items })),
  FavoriteUnpinned: ({ favorites }: FavoritesState, { favoriteId }: FavoriteUnpinned): FavoritesState => ({
    favorites: Arr.filter(favorites, (one) => one.id !== favoriteId),
  }),
  FavoriteUsed: (state: FavoritesState, { favoriteId }: FavoriteUsed): FavoritesState =>
    changed(state, favoriteId, (favorite) => ({ ...favorite, uses: favorite.uses + 1 })),
};
