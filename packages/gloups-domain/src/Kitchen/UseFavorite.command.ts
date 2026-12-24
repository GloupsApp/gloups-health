import * as Domain from '@alchemy.run/domain';
import * as Schema from 'effect/Schema';

import { Id } from '../Day/limits.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { PersonId } from '../Person.id.ts';
import { Session } from '../Session.middleware.ts';
import { Throttle } from '../Throttle.middleware.ts';
import { FavoriteNotFound } from './FavoriteNotFound.rejection.ts';

export class FavoriteUsed extends Domain.Event('FavoriteUsed', { favoriteId: Schema.String }) {}

/** Counts one use, so what someone reaches for most rises to the top. */
export class UseFavorite extends Domain.Command('UseFavorite', {
  middleware: [Session, Throttle],
  input: { person: PersonId, favoriteId: Id },
  events: [FavoriteUsed],
  rejects: [NotYours, FavoriteNotFound],
}) {}
