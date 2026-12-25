import * as Domain from '@alchemy.run/domain';

import { NotYours } from '../NotYours.rejection.ts';
import { isPersonId, ownedView } from '../owned.ts';
import { Session } from '../Session.middleware.ts';
import { Favorites } from './Favorites.aggregate.ts';
import { FavoritesState, foldFavorites, nothingPinned } from './Favorites.state.ts';

/** The favourites as their owner reads them. */
export class FavoriteList extends Domain.View('FavoriteList', {
  from: [Favorites],
  key: Favorites,
  middleware: [Session],
  rejects: [NotYours],
  state: FavoritesState,
  initial: nothingPinned,
  evolve: foldFavorites,
}) {}

export const FavoriteListLive = FavoriteList.toLayer(ownedView(isPersonId));
