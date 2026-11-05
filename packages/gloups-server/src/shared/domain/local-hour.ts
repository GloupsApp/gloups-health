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

const MINUTES = new Map<string, Intl.DateTimeFormat>();

/** Minutes since midnight on the person's clock. */
export function localMinuteOfDay(at: Date, timeZone: string): number {
  let minutes = MINUTES.get(timeZone);
  if (minutes === undefined) {
    minutes = new Intl.DateTimeFormat('en-US', { minute: 'numeric', timeZone });
    MINUTES.set(timeZone, minutes);
  }
  return localHour(at, timeZone) * 60 + Number(minutes.format(at));
}
