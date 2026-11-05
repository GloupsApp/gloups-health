const FORMAT: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
};
const FRENCH = new Intl.DateTimeFormat('fr-FR', FORMAT);

/**
 * The hour as the person reads it on their own clock. Meals are stored as
 * instants, and a model shown 10:05Z reads mid-morning when it is lunchtime in
 * Paris. Without the person's zone, the server's own locale stands in.
 */
export function localMoment(date: Date, timeZone?: string): string {
  return timeZone === undefined ? FRENCH.format(date) : new Intl.DateTimeFormat('fr-FR', { ...FORMAT, timeZone }).format(date);
}
