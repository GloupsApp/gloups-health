import { dual } from 'effect/Function';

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
export const localMoment: {
  (timeZone: string): (date: Date) => string;
  (date: Date, timeZone: string): string;
} = dual(2, (date: Date, timeZone: string): string =>
  new Intl.DateTimeFormat('fr-FR', { ...FORMAT, timeZone }).format(date),
);
