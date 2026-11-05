/** One formatter per zone: building one costs far more than using it. */
const HOURS = new Map<string, Intl.DateTimeFormat>();

export function localHour(now: Date, timeZone: string): number {
  let hours = HOURS.get(timeZone);
  if (hours === undefined) {
    hours = new Intl.DateTimeFormat('en-US', { hour: 'numeric', hourCycle: 'h23', timeZone });
    HOURS.set(timeZone, hours);
  }
  return Number(hours.format(now));
}
