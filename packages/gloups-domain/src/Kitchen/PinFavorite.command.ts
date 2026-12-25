import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { Id, LineId, Name, Servings } from '../Day/limits.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Favorite } from '../rules/favorite.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';

/** The person has as many favourites as a list can hold. */
export class TooManyFavorites extends Domain.Rejection('TooManyFavorites', {}, { httpApiStatus: 409 }) {}

export class FavoritePinned extends Domain.Event('FavoritePinned', { favorite: Favorite }) {}

/** Pins a meal or one of its foods, as `snapshot` copies it: the meal can then change or go. */
export class PinFavorite extends Domain.Command('PinFavorite', {
  middleware: [Session, Throttle],
  input: {
    person: PersonId,
    favorite: Schema.Struct({
      ...Favorite.fields,
      /** Made by the phone, so it can be used or unpinned before the server hears of it. */
      id: Id,
      title: Name,
      items: Servings,
      sourceMealId: Schema.NullOr(Id),
      sourceItemId: Schema.NullOr(LineId),
    }),
  },
  events: [FavoritePinned],
  rejects: [NotYours, TooManyFavorites],
}) {}
