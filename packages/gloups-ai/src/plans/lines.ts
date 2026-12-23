/** What the messages of the three plans say alike. */
import type { MealType } from '@gloups/domain/rules/meal';
import type { Kitchen } from '@gloups/domain/rules/kitchen';
import * as Arr from 'effect/Array';
import * as DateTime from 'effect/DateTime';

import { appliancesLine, describeKitchen } from './kitchen.ts';

const MONTH = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' });
const WEEKDAY = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', timeZone: 'UTC' });

export const MOMENT: Record<MealType, string> = {
  breakfast: 'petit-déjeuner',
  lunch: 'déjeuner',
  dinner: 'dîner',
  snack: 'collation ou dessert',
};

const midnight = (date: string) => DateTime.makeUnsafe(`${date}T00:00:00Z`);
export const monthOf = (date: string): string => DateTime.formatIntl(midnight(date), MONTH);
export const weekdayOf = (date: string): string => DateTime.formatIntl(midnight(date), WEEKDAY);

export const tableLine = (people: number): string => `Personnes à table: ${people}, elle comprise.`;

/** Set only when there is more than one: a recipe is for one person unless told. */
export const householdLines = ({ household }: Kitchen): readonly string[] =>
  household > 1 ? [tableLine(household)] : [];

export interface Tastes {
  readonly kitchen: Kitchen;
  readonly recentTitles: readonly string[];
  /** One direction to follow, when the person likes to discover. */
  readonly inspiration: string | null;
}

/** What every plan ends with: the kitchen, then what to steer away from and towards. */
export const tasteLines = ({ inspiration, kitchen, recentTitles }: Tastes): readonly string[] => [
  appliancesLine(kitchen),
  ...describeKitchen(kitchen),
  ...(recentTitles.length === 0
    ? []
    : [`Déjà mangé ou prévu ces derniers jours, à ne pas reproposer: ${Arr.join(recentTitles, ', ')}.`]),
  ...(inspiration === null ? [] : [inspiration]),
];
