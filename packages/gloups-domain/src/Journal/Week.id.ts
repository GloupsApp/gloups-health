import { dual } from 'effect/Function';
import * as Schema from 'effect/Schema';

import { dateOf, isDayId } from '../Day/Day.id.ts';
import { personOf } from '../owned.ts';
import type { PersonId } from '../Person.id.ts';
import { mondayOf } from '../rules/calendar.ts';

/** One week of one person, named by its Monday: `<person>.<YYYY-MM-DD>`. */
export const WeekId = Schema.String.pipe(Schema.brand('WeekId'));
export type WeekId = typeof WeekId.Type;

/** The week any of its seven days is in. */
export const weekIdOf: {
  (date: string): (person: PersonId) => WeekId;
  (person: PersonId, date: string): WeekId;
} = dual(2, (person: PersonId, date: string): WeekId => WeekId.make(`${person}.${mondayOf(date)}`));

export function weekOfDay(day: string): WeekId {
  return weekIdOf(personOf(day), dateOf(day));
}

/** A person, then a Monday that exists. */
export function isWeekId(id: string): boolean {
  return isDayId(id) && mondayOf(dateOf(id)) === dateOf(id);
}
