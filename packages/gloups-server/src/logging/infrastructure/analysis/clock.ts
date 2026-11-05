const FORMAT: Intl.DateTimeFormatOptions = {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  hour: '2-digit',
  minute: '2-digit',
};

/**
 * The hour as the person reads it on their own clock. Meals are stored as
 * instants, and a model shown 10:05Z reads mid-morning when it is lunchtime in
 * Paris.
 */
export function localMoment(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('fr-FR', { ...FORMAT, timeZone }).format(date);
}
