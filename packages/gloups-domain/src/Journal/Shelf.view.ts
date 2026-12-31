import * as Domain from '@alchemy.run/domain';
import * as Arr from 'effect/Array';
import * as Order from 'effect/Order';
import * as Schema from 'effect/Schema';

import { Day } from '../Day/Day.aggregate.ts';
import { dateOf } from '../Day/Day.id.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { isPersonId, ownedView, personOf } from '../owned.ts';
import { PersonId } from '../Person.id.ts';
import { Session } from '../Session.middleware.ts';
import { monthOf } from './Month.id.ts';

const ShelfState = Schema.Struct({ months: Schema.Array(Schema.String) });
type ShelfState = typeof ShelfState.Type;

const latestFirst = Order.flip(Order.String);

function shelved(shelf: ShelfState, _: unknown, { source }: { readonly source: { readonly id: string } }): ShelfState {
  const month = monthOf(dateOf(source.id));
  return Arr.contains(shelf.months, month) ? shelf : { months: Arr.sort([...shelf.months, month], latestFirst) };
}

/**
 * Every month a person has a day in, latest first: where history, export and
 * erasure start.
 *
 * It lives as long as the account and a view keeps every input it is given, so
 * it is given only what can begin a day, without the day's state. Every other
 * event needs one of these before it.
 */
export class Shelf extends Domain.View('Shelf', {
  from: [Day],
  key: PersonId,
  keyOf: { Day: ({ source }) => personOf(source.id) },
  middleware: [Session],
  rejects: [NotYours],
  state: ShelfState,
  initial: { months: [] },
  evolve: {
    MealLogged: shelved,
    EstimateAsked: shelved,
    MealPlanned: shelved,
    HungerNoted: shelved,
    FastNoted: shelved,
  },
  events: [],
}) {}

export const ShelfLive = Shelf.toLayer(ownedView(isPersonId));
