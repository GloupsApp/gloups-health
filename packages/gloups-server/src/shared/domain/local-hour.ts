import { DateTime } from 'effect';

export function localHour(now: Date, timeZone: string): number {
  return DateTime.getPart(DateTime.makeZonedUnsafe(now, { timeZone }), 'hour');
}

/** Minutes since midnight on the person's clock. */
export function localMinuteOfDay(at: Date, timeZone: string): number {
  const { hour, minute } = DateTime.toParts(DateTime.makeZonedUnsafe(at, { timeZone }));
  return hour * 60 + minute;
}
