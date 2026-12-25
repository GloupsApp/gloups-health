import * as DateTime from 'effect/DateTime';
import { dual } from 'effect/Function';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

/**
 * A day is where the person lives, not where the server runs. Instants are
 * whole milliseconds since 1970 and calendar days are `YYYY-MM-DD`, so neither
 * can be taken for the other.
 */
export const Instant = Schema.Int;

/**
 * An instant someone sends, from 1970 to 2100. Events keep any whole number for
 * ever, and one no calendar has would fail every later read of its day.
 */
export const GivenInstant = Instant.check(Schema.isBetween({ minimum: 0, maximum: Date.UTC(2100, 0) }));

export const DAY_MS = 86_400_000;

/** The clock of someone who has not said theirs yet. */
export const DEFAULT_TIME_ZONE = 'Europe/Paris';

/**
 * Formatters are costly to build and zones few: one of each per zone, kept.
 * `DateTime` gives the same days and hours, but takes six times as long for a
 * `dayKey` and twice as long for a wall clock on Bun. A phone calls these for
 * each meal it lists: measure a year of history there before the switch.
 */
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

/**
 * The instant a clock in that zone shows this time, given as if it were UTC. Of
 * a time the clocks repeat, the first; a time they skip moves on by the gap.
 */
function instantOf(shown: number, timeZone: string): number {
  const before = offsetMs(shown - DAY_MS, timeZone);
  const early = shown - before;
  if (offsetMs(early, timeZone) === before) return early;
  const after = offsetMs(shown + DAY_MS, timeZone);
  const late = shown - after;
  return offsetMs(late, timeZone) === after ? late : early;
}

function midnightUtc(date: string): number {
  return Date.parse(`${date}T00:00:00.000Z`);
}

/** The calendar day an instant falls on in UTC. */
export function utcDay(at: number): string {
  return DateTime.formatIsoDateUtc(DateTime.makeUnsafe(at));
}

/** The first and last instants of a calendar day, for someone in that zone. */
export interface DayWindow {
  readonly start: number;
  readonly end: number;
}

export const dayWindow: {
  (timeZone: string): (date: string) => DayWindow;
  (date: string, timeZone: string): DayWindow;
} = dual(2, (date: string, timeZone: string): DayWindow => {
  const midnight = midnightUtc(date);
  return { start: instantOf(midnight, timeZone), end: instantOf(midnight + DAY_MS, timeZone) - 1 };
});

/** Which calendar day an instant falls on for someone in that zone. */
export const dayKey: {
  (timeZone: string): (at: number) => string;
  (at: number, timeZone: string): string;
} = dual(2, (at: number, timeZone: string): string => {
  let calendar = CALENDARS.get(timeZone);
  if (calendar === undefined) {
    calendar = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
    CALENDARS.set(timeZone, calendar);
  }
  return calendar.format(at);
});

/** Minutes since midnight on the person's clock. */
export const localMinuteOfDay: {
  (timeZone: string): (at: number) => number;
  (at: number, timeZone: string): number;
} = dual(2, (at: number, timeZone: string): number => {
  const shown = at + offsetMs(at, timeZone);
  return Math.floor((shown - Math.floor(shown / DAY_MS) * DAY_MS) / 60_000);
});

export const localHour: {
  (timeZone: string): (at: number) => number;
  (at: number, timeZone: string): number;
} = dual(2, (at: number, timeZone: string): number => Math.floor(localMinuteOfDay(at, timeZone) / 60));

/**
 * The instant a clock in that zone shows this many minutes past midnight.
 * Adding them to the start of the day would assume every day lasts 24 hours,
 * and two a year do not.
 */
export const atWallClock: {
  (minutes: number, timeZone: string): (date: string) => number;
  (date: string, minutes: number, timeZone: string): number;
} = dual(3, (date: string, minutes: number, timeZone: string): number =>
  instantOf(midnightUtc(date) + minutes * 60_000, timeZone),
);

/** A calendar day moved on the calendar: no clock change can shift it. */
export const addDays: {
  (days: number): (date: string) => string;
  (date: string, days: number): string;
} = dual(2, (date: string, days: number): string => utcDay(midnightUtc(date) + days * DAY_MS));

/** Days from one calendar day to another, negative when it comes before. */
export const daysBetween: {
  (to: string): (from: string) => number;
  (from: string, to: string): number;
} = dual(2, (from: string, to: string): number => (midnightUtc(to) - midnightUtc(from)) / DAY_MS);

/** The Monday of the week a calendar day belongs to. */
export function mondayOf(date: string): string {
  const weekday = DateTime.getPartUtc(DateTime.makeUnsafe(midnightUtc(date)), 'weekDay');
  return addDays(date, -((weekday + 6) % 7));
}

/** A calendar day, YYYY-MM-DD, that exists: no 2026-02-30. */
export function isIsoDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const at = midnightUtc(date);
  return !Number.isNaN(at) && utcDay(at) === date;
}

export const IsoDate = Schema.String.check(Schema.makeFilter(isIsoDate, { message: 'invalid_date' }));

/** A zone this runtime can slice days in. */
function isTimeZone(timeZone: string): boolean {
  if (!Str.isNonEmpty(timeZone)) return false;
  try {
    offsetMs(0, timeZone);
    return true;
  } catch {
    return false;
  }
}

/** An IANA zone, checked where someone sends one; anything else would fail every later read. */
export const TimeZone = Schema.String.check(
  Schema.isMaxLength(64),
  Schema.makeFilter(isTimeZone, { message: 'invalid_time_zone' }),
);
