import { DateTime } from 'effect';

/** The instant these milliseconds, or this ISO string, name. Reads no clock. */
export function dateAt(instant: number | string): Date {
  return DateTime.toDateUtc(DateTime.makeUnsafe(instant));
}

/** A calendar day, counted back on the calendar: no clock change can shift it. */
export function daysBefore(date: string, days: number): string {
  return DateTime.formatIsoDate(DateTime.subtract(DateTime.makeUnsafe(date), { days }));
}

/**
 * The instant a clock in that zone shows this many minutes past midnight.
 * Adding them to the start of the day would assume every day lasts 24 hours,
 * and two a year do not. The zone goes in already named: given a string,
 * DateTime refuses `GMT+0` and `+02`, which `timeZoneSchema` accepts.
 */
export function atWallClock(date: string, minutes: number, timeZone: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  return DateTime.toDateUtc(
    DateTime.makeZonedUnsafe(
      { year, month, day, hour: Math.floor(minutes / 60), minute: minutes % 60 },
      { timeZone: DateTime.zoneMakeNamedUnsafe(timeZone), adjustForTimeZone: true },
    ),
  );
}
