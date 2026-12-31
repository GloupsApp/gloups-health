import * as Domain from '@alchemy.run/domain';

import { Day } from '../Day/Day.aggregate.ts';
import { NotYours } from '../NotYours.rejection.ts';
import { isPersonId, ownedView, personOf } from '../owned.ts';
import { PersonId } from '../Person.id.ts';
import { Session } from '../Session.middleware.ts';
import { foldHabits, HabitsState, noHabits } from './Habits.state.ts';

/**
 * What a person eats again and again, and what they keep putting right.
 *
 * It lives as long as the account and a view keeps every input it is given, so
 * it reads the days' own events, which do not carry the whole day each time.
 */
export class Habits extends Domain.View('Habits', {
  from: [Day],
  key: PersonId,
  keyOf: { Day: ({ source }) => personOf(source.id) },
  middleware: [Session],
  rejects: [NotYours],
  state: HabitsState,
  initial: noHabits,
  evolve: foldHabits,
  // Nothing listens to it: an event passed on would be kept with every meal here.
  events: [],
}) {}

export const HabitsLive = Habits.toLayer(ownedView(isPersonId));
