import { dual } from 'effect/Function';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import { dateOf } from '../Day/Day.id.ts';
import { isPersonId, personOf } from '../owned.ts';
import type { PersonId } from '../Person.id.ts';
import { isIsoDate } from '../rules/calendar.ts';

/** One calendar month of one person: `<person>.<YYYY-MM>`. */
export const MonthId = Schema.String.pipe(Schema.brand('MonthId'));
export type MonthId = typeof MonthId.Type;

/** The month a calendar day belongs to, as `YYYY-MM`. */
export function monthOf(date: string): string {
  return Str.slice(0, 7)(date);
}

export const monthIdOf: {
  (month: string): (person: PersonId) => MonthId;
  (person: PersonId, month: string): MonthId;
} = dual(2, (person: PersonId, month: string): MonthId => MonthId.make(`${person}.${month}`));

export function monthOfDay(day: string): MonthId {
  return monthIdOf(personOf(day), monthOf(dateOf(day)));
}

/** A person, then a month that exists. */
export function isMonthId(id: string): boolean {
  return isPersonId(personOf(id)) && isIsoDate(`${dateOf(id)}-01`);
}
