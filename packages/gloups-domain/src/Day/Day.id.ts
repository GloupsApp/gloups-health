import { dual } from 'effect/Function';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import { isPersonId, personOf } from '../owned.ts';
import type { PersonId } from '../Person.id.ts';
import { isIsoDate } from '../rules/calendar.ts';

/** One calendar day of one person: `<person>.<YYYY-MM-DD>`, on the clock where they lived it. */
export const DayId = Schema.String.pipe(Schema.brand('DayId'));
export type DayId = typeof DayId.Type;

export const dayOf: {
  (date: string): (person: PersonId) => DayId;
  (person: PersonId, date: string): DayId;
} = dual(2, (person: PersonId, date: string): DayId => DayId.make(`${person}.${date}`));

/** The calendar day an id names, as `YYYY-MM-DD`. */
export function dateOf(day: string): string {
  return Str.slice(personOf(day).length + 1)(day);
}

/**
 * A person, then a day that exists. A command and a view check it rather than
 * the schema: the prover cannot build an id out of a pattern.
 */
export function isDayId(id: string): boolean {
  return isPersonId(personOf(id)) && isIsoDate(dateOf(id));
}
