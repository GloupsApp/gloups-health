import * as Arr from 'effect/Array';
import * as Str from 'effect/String';

import { addDays, atWallClock, dayKey } from '../rules/calendar.ts';

/**
 * When a meal was eaten, from what the person said: a day back and a time on
 * their own clock. Nothing said is now; a time still ahead today is now too.
 */
export function eatenAt(input: {
  readonly now: number;
  readonly timeZone: string;
  readonly daysAgo?: number | undefined;
  /** HH:mm. */
  readonly time?: string | undefined;
}): number {
  const { daysAgo = 0, now, time, timeZone } = input;
  if (daysAgo === 0 && time === undefined) return now;
  const [hours, minutes = 0] = Arr.map(Str.split(time ?? '12:00', ':'), Number);
  const date = addDays(dayKey(now, timeZone), -daysAgo);
  return Math.min(now, atWallClock(date, hours * 60 + minutes, timeZone));
}
