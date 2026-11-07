import { DateTime } from 'effect';

/**
 * The zone goes in already named: given a string, DateTime refuses `GMT+0` and
 * `+02`, which Intl and the contract's `timeZoneSchema` both accept.
 */
function onTheirClock(at: Date, timeZone: string) {
  return DateTime.makeZonedUnsafe(at, { timeZone: DateTime.zoneMakeNamedUnsafe(timeZone) });
}

export function localHour(now: Date, timeZone: string): number {
  return DateTime.getPart(onTheirClock(now, timeZone), 'hour');
}

/** Minutes since midnight on the person's clock. */
export function localMinuteOfDay(at: Date, timeZone: string): number {
  const { hour, minute } = DateTime.toParts(onTheirClock(at, timeZone));
  return hour * 60 + minute;
}
