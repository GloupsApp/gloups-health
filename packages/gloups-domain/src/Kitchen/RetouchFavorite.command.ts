import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { Id, Name, Servings } from '../Day/limits.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Favorite } from '../rules/favorite.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { FavoriteNotFound } from './FavoriteNotFound.rejection.ts';

export class FavoriteRetouched extends Domain.Event('FavoriteRetouched', {
  favoriteId: Schema.String,
  title: Schema.String,
  items: Favorite.fields.items,
}) {}

/** Gives a favourite a new name, or other foods: the copy is the person's to edit. */
export class RetouchFavorite extends Domain.Command('RetouchFavorite', {
  middleware: [Session, Throttle],
  input: {
    person: PersonId,
    favoriteId: Id,
    title: Schema.optionalKey(Name),
    items: Schema.optionalKey(Servings),
  },
  events: [FavoriteRetouched],
  rejects: [NotYours, FavoriteNotFound],
}) {}
