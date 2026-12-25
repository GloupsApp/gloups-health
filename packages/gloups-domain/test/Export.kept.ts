import type { DayMeal } from '../src/Day/Meal.ts';
import { PersonId } from '../src/Person.id.ts';
import type { ActivityDay, WeighIn } from '../src/rules/body.ts';
import type { Favorite } from '../src/rules/favorite.ts';
import type { Kitchen } from '../src/rules/kitchen.ts';
import type { Portion } from '../src/rules/meal.ts';
import { type PlannedMeal, planOf } from '../src/rules/planned.ts';
import type { Profile } from '../src/rules/profile.ts';
import { food } from './Day.fixtures.ts';
import { meal } from './Journal.fixtures.ts';

/*
 * One synthetic person, over three months. `scripts/capture-export.ts` writes
 * them in the database of the server before the rebuild, and keeps what it
 * exports; `Export.test.ts` has the model export the same.
 */

const at = (iso: string) => Date.parse(iso);

export const person = PersonId.make('ada');
export const createdAt = at('2026-10-01T06:12:13.456Z');
export const consent = { version: 2, givenAt: at('2026-10-01T06:15:00.000Z') };
export const signInWays = ['credential', 'apple'];

export const kitchen: Kitchen = {
  equipment: ['oven', 'cookingRobot'],
  household: 3,
  diet: 'vegetarian',
  allergies: ['nuts', 'lactose'],
  dislikes: 'coriandre',
  cookingLevel: 'keen',
  novelty: true,
};
export const pantry = ['riz', "huile d'olive"];

export const profile: Profile = {
  sex: 'female',
  birthYear: 1990,
  heightCm: 165,
  weightKg: 63.4,
  activityLevel: 'light',
  goal: 'lose',
  rateKgPerWeek: 0.3,
  targetWeightKg: 60,
  timeZone: 'Europe/Paris',
  expecting: false,
  skippedMoments: ['breakfast'],
};

export const weighIns: readonly WeighIn[] = [
  { at: at('2026-10-02T07:00:00.000Z'), kg: 64.2, source: 'manual' },
  { at: at('2026-11-02T07:00:00.000Z'), kg: 63.4, source: 'health' },
];
export const activity: readonly ActivityDay[] = [
  { date: '2026-10-02', activeKcal: 410, steps: 9000 },
  { date: '2026-10-03', activeKcal: 0, steps: 120 },
];

const measured = (portion: Partial<Portion> & Pick<Portion, 'kcal'>): Portion => ({
  quantity: 150,
  unit: 'g',
  grams: 150,
  proteinG: 4.2,
  carbG: 44,
  fatG: 0.5,
  fiberG: 1.1,
  alcoholG: 0,
  ...portion,
});
const line = (name: string, portion: Portion) => ({ ...food({ name, kcal: portion.kcal }), portion });

/** The meals of each day, latest day first and out of their order: a day keeps them as they were logged. */
export const meals: Readonly<Record<string, readonly DayMeal[]>> = {
  // Lived in November, in Paris, though it was still October by UTC.
  '2026-11-01': [
    meal({
      id: 'late',
      eatenAt: at('2026-10-31T23:20:00.000Z'),
      mealType: 'snack',
      source: 'barcode',
      title: 'Yaourt',
      model: null,
      spread: 0,
      foods: [line('Yaourt', measured({ kcal: 61, quantity: 1, unit: 'pot', grams: null }))],
    }),
  ],
  '2026-10-02': [
    meal({
      id: 'dinner',
      eatenAt: at('2026-10-02T18:30:00.000Z'),
      mealType: 'dinner',
      source: 'photo',
      title: 'Vin et fromage',
      photos: ['ada/dinner/0.jpg'],
      foods: [line('Vin rouge', measured({ kcal: 106, unit: 'ml', alcoholG: 13.2, carbG: 0.3 }))],
    }),
    meal({
      id: 'lunch',
      eatenAt: at('2026-10-02T10:30:00.123Z'),
      source: 'voice',
      title: 'Riz au poulet',
      foods: [line('Riz', measured({ kcal: 200 })), line('Poulet', measured({ kcal: 320, proteinG: 26.4 }))],
    }),
  ],
};

export const plans: Readonly<Record<string, readonly PlannedMeal[]>> = {
  '2026-12-01': [
    { mealType: 'snack', ...planOf({ title: 'Pomme', totalKcal: 80 }) },
    {
      mealType: 'lunch',
      ...planOf({
        title: 'Soupe',
        totalKcal: 350,
        proteinG: 12.5,
        minutes: 25,
        ingredients: [{ name: 'Poireaux', quantity: '3', alternative: null }],
        description: 'Douce et chaude.',
        steps: ['Couper.', 'Cuire.'],
        note: 'Au frigo',
      }),
    },
  ],
};

export const favorites: ReadonlyArray<{ readonly favorite: Favorite; readonly pinnedAt: number }> = [
  {
    favorite: {
      id: 'f-1',
      kind: 'food',
      title: 'Pomme',
      items: [{ name: 'Pomme', hidden: false, portion: measured({ kcal: 80 }) }],
      sourceMealId: null,
      sourceItemId: null,
    },
    pinnedAt: at('2026-10-05T08:00:00.000Z'),
  },
  {
    favorite: {
      id: 'f-2',
      kind: 'meal',
      title: 'Salade',
      items: [
        { name: 'Salade', hidden: false, portion: measured({ kcal: 20 }) },
        { name: 'Huile', hidden: true, portion: measured({ kcal: 90 }) },
      ],
      sourceMealId: 'lunch',
      sourceItemId: null,
    },
    pinnedAt: at('2026-10-04T08:00:00.000Z'),
  },
];

interface Message {
  readonly role: 'user' | 'assistant';
  readonly content: string;
  readonly at: number;
}
/** A question and its answer, twice. */
export const talks: ReadonlyArray<readonly [asked: Message, answered: Message]> = [
  [
    { role: 'user', content: 'Que manger ce soir ?', at: at('2026-10-02T17:00:00.000Z') },
    { role: 'assistant', content: 'Une soupe.', at: at('2026-10-02T17:00:09.500Z') },
  ],
  [
    { role: 'user', content: 'Et demain ?', at: at('2026-10-31T23:59:58.000Z') },
    { role: 'assistant', content: 'Des lentilles.', at: at('2026-11-01T00:00:03.000Z') },
  ],
];
