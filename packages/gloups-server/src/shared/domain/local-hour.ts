import { DateTime } from 'effect';
import { dual } from 'effect/Function';

/**
 * The zone goes in already named: given a string, DateTime refuses `GMT+0` and
 * `+02`, which Intl and the contract's `timeZoneSchema` both accept.
 */
function onTheirClock(at: Date, timeZone: string) {
  return DateTime.makeZonedUnsafe(at, { timeZone: DateTime.zoneMakeNamedUnsafe(timeZone) });
}

export const localHour: {
  (timeZone: string): (now: Date) => number;
  (now: Date, timeZone: string): number;
} = dual(2, (now: Date, timeZone: string): number => DateTime.getPart(onTheirClock(now, timeZone), 'hour'));

/** Minutes since midnight on the person's clock. */
export const localMinuteOfDay: {
  (timeZone: string): (at: Date) => number;
  (at: Date, timeZone: string): number;
} = dual(2, (at: Date, timeZone: string): number => {
  const { hour, minute } = DateTime.toParts(onTheirClock(at, timeZone));
  return hour * 60 + minute;
});
