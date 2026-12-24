import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { Id } from '../Day/limits.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { FavoriteNotFound } from './FavoriteNotFound.rejection.ts';

export class FavoriteUnpinned extends Domain.Event('FavoriteUnpinned', { favoriteId: Schema.String }) {}

export class UnpinFavorite extends Domain.Command('UnpinFavorite', {
  middleware: [Session, Throttle],
  input: { person: PersonId, favoriteId: Id },
  events: [FavoriteUnpinned],
  rejects: [NotYours, FavoriteNotFound],
}) {}
