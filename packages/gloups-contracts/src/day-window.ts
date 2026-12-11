import * as DateTime from 'effect/DateTime';
import { dual } from 'effect/Function';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';
import { text } from './schema';

/**
 * A day is where the person lives, not where the server runs. Slicing days in
 * UTC put a meal eaten after midnight in Paris on the day before, and did the
 * same to the activity read from the phone.
 */

/** Formatters are costly to build and zones few: one of each per zone, kept. */
const CLOCKS = new Map<string, Intl.DateTimeFormat>();
const CALENDARS = new Map<string, Intl.DateTimeFormat>();

function offsetMs(at: number, timeZone: string): number {
  let clock = CLOCKS.get(timeZone);
  if (clock === undefined) {
    clock = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    CLOCKS.set(timeZone, clock);
  }

  let year = 0;
  let month = 0;
  let day = 0;
  let hour = 0;
  let minute = 0;
  let second = 0;
  for (const part of clock.formatToParts(at)) {
    if (part.type === 'year') year = Number(part.value);
    else if (part.type === 'month') month = Number(part.value);
    else if (part.type === 'day') day = Number(part.value);
    else if (part.type === 'hour') hour = Number(part.value);
    else if (part.type === 'minute') minute = Number(part.value);
    else if (part.type === 'second') second = Number(part.value);
  }
  return Date.UTC(year, month - 1, day, hour, minute, second) - Math.floor(at / 1000) * 1000;
}

/** The instant as a `Date`, which is what callers store and compare. */
function dateAt(epochMillis: number): Date {
  return DateTime.toDateUtc(DateTime.makeUnsafe(epochMillis));
}

/** The first instant of a calendar day, given as its UTC midnight. */
function dayStart(naive: number, timeZone: string): number {
  // Two passes: the offset itself can differ on either side of a clock change.
  const guess = naive - offsetMs(naive, timeZone);
  const start = naive - offsetMs(guess, timeZone);
  // Where the clock jumps over midnight, that lands in the evening before:
  // the day then starts at the jump, which midnight on the old offset is.
  const offset = offsetMs(start, timeZone);
  return start + offset < naive ? naive - offset : start;
}

/** The instants a calendar day spans for someone in that zone. */
export const dayWindow: {
  (timeZone: string): (date: string) => { start: Date; end: Date };
  (date: string, timeZone: string): { start: Date; end: Date };
} = dual(2, (date: string, timeZone: string): { start: Date; end: Date } => {
  const naive = Date.parse(`${date}T00:00:00.000Z`);
  return {
    start: dateAt(dayStart(naive, timeZone)),
    end: dateAt(dayStart(naive + 86_400_000, timeZone) - 1),
  };
});

/** Which calendar day an instant falls on for someone in that zone. */
export const dayKey: {
  (timeZone: string): (at: Date) => string;
  (at: Date, timeZone: string): string;
} = dual(2, (at: Date, timeZone: string): string => {
  let calendar = CALENDARS.get(timeZone);
  if (calendar === undefined) {
    calendar = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    CALENDARS.set(timeZone, calendar);
  }
  return calendar.format(at);
});

/** A calendar day, YYYY-MM-DD, that exists: no 2026-02-30. */
export const isoDateSchema = Schema.String.check(
  Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/),
  Schema.makeFilter(
    (date) => {
      const at = Date.parse(`${date}T00:00:00.000Z`);
      return !Number.isNaN(at) && DateTime.makeUnsafe(at).pipe(DateTime.formatIso, Str.startsWith(date));
    },
    { message: 'invalid_date' },
  ),
);

/** An IANA zone this runtime can slice days in; anything else would fail every later read. */
export const timeZoneSchema = text(1, 64).check(
  Schema.makeFilter(
    (timeZone) => {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone });
        return true;
      } catch {
        return false;
      }
    },
    { message: 'invalid_time_zone' },
  ),
);
