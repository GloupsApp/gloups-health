import { AskEstimate } from '@gloups/domain/Day/AskEstimate.command';
import { dayOf } from '@gloups/domain/Day/Day.id';
import { LogMeal } from '@gloups/domain/Day/LogMeal.command';
import { PersonId } from '@gloups/domain/Person.id';
import type { Favorite } from '@gloups/domain/rules/favorite';
import type { Food } from '@gloups/domain/rules/meal';

export const sam = PersonId.make('sam');
export const alex = PersonId.make('alex');
export const monday = dayOf(sam, '2026-12-21');
export const tuesday = dayOf(sam, '2026-12-22');
export const noon = Date.UTC(2026, 11, 21, 12);

export const food = ({ kcal, name }: { readonly name: string; readonly kcal: number }): Food => ({
  name,
  hidden: false,
  confidence: 0.8,
  alternatives: [{ name: `${name}, brown`, kcal: kcal + 10, proteinG: 3, carbG: 20, fatG: 1, fiberG: 3, alcoholG: 0 }],
  portion: { quantity: 100, unit: 'g', grams: 100, kcal, proteinG: 3, carbG: 28, fatG: 0, fiberG: 1, alcoholG: 0 },
});
export const rice = food({ name: 'Rice', kcal: 130 });
export const chicken = food({ name: 'Chicken', kcal: 200 });

/** A meal of rice, as someone pins it. */
export const copyOf = (title: string): Omit<Favorite, 'id'> => ({
  kind: 'meal',
  title,
  items: [{ name: rice.name, hidden: false, portion: rice.portion }],
  sourceMealId: null,
  sourceItemId: null,
});

export const logged = (said: Partial<LogMeal> & Pick<LogMeal, 'mealId'>) =>
  LogMeal.make({
    day: monday,
    eatenAt: noon,
    mealType: 'lunch',
    source: 'manual',
    title: 'Rice and chicken',
    spread: 0,
    photos: [],
    items: [rice, chicken],
    ...said,
  });

export const asked = (said: Partial<AskEstimate> & Pick<AskEstimate, 'mealId'>) =>
  AskEstimate.make({
    day: monday,
    readingId: `r-${said.mealId}`,
    aim: { _tag: 'NewMeal', evidence: { _tag: 'Words', text: 'a bowl of rice', spoken: false } },
    eatenAt: noon,
    language: 'en',
    ...said,
  });

export const photographed = (mealId: string) =>
  asked({
    mealId,
    aim: {
      _tag: 'NewMeal',
      evidence: { _tag: 'Photo', key: `sam/${mealId}/0.jpg`, note: null, depth: null },
    },
  });
