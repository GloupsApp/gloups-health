import type { Estimation, EstimationItem } from '@gloups/domain/Ai/Estimation';
import type { Language } from '@gloups/domain/rules/language';
import type { MealType } from '@gloups/domain/rules/meal';
import * as Arr from 'effect/Array';

type Words = Record<Language, string>;

const TITLE: Words = { en: 'Roast chicken and rice', fr: 'Poulet rôti et riz' };
const SCALE: Words = { en: '26 cm plate', fr: 'assiette de 26 cm' };

/** A sure food, one to vouch for and one assumed from the cooking: every state a line has on screen. */
const FOODS: readonly (Omit<EstimationItem, 'alternatives' | 'name'> & {
  readonly name: Words;
  readonly alternatives: readonly (Omit<EstimationItem['alternatives'][number], 'name'> & { readonly name: Words })[];
})[] = [
  {
    name: { en: 'Roast chicken', fr: 'Poulet rôti' },
    quantity: 150,
    unit: 'g',
    grams: 150,
    ciqualCode: null,
    hidden: false,
    kcal: 245,
    proteinG: 41,
    carbG: 0,
    fatG: 9,
    fiberG: 0,
    alcoholG: 0,
    alternatives: [],
    confidence: 0.9,
  },
  {
    name: { en: 'White rice', fr: 'Riz blanc' },
    quantity: 180,
    unit: 'g',
    grams: 180,
    ciqualCode: null,
    hidden: false,
    kcal: 261,
    proteinG: 5.2,
    carbG: 57.2,
    fatG: 0.7,
    fiberG: 1.4,
    alcoholG: 0,
    alternatives: [],
    confidence: 0.85,
  },
  {
    name: { en: 'Mayonnaise', fr: 'Mayonnaise' },
    quantity: 1,
    unit: 'c. à s.',
    grams: 15,
    ciqualCode: null,
    hidden: false,
    kcal: 105,
    proteinG: 0.2,
    carbG: 0.2,
    fatG: 11.5,
    fiberG: 0,
    alcoholG: 0,
    alternatives: [
      {
        name: { en: 'Yogurt sauce', fr: 'Sauce au yaourt' },
        kcal: 15,
        proteinG: 0.8,
        carbG: 1.1,
        fatG: 0.8,
        fiberG: 0,
        alcoholG: 0,
      },
    ],
    confidence: 0.4,
  },
  {
    name: { en: 'Olive oil', fr: "Huile d'olive" },
    quantity: 1,
    unit: 'c. à c.',
    grams: 5,
    ciqualCode: null,
    hidden: true,
    kcal: 45,
    proteinG: 0,
    carbG: 0,
    fatG: 5,
    fiberG: 0,
    alcoholG: 0,
    alternatives: [],
    confidence: 0.7,
  },
];

/** The one plate there is, whatever was told or shown. */
export const plateIn = (asked: {
  readonly language: Language;
  readonly mealType: MealType;
  readonly photo: boolean;
}): Estimation => ({
  title: TITLE[asked.language],
  mealType: asked.mealType,
  items: Arr.map(FOODS, (food) => ({
    ...food,
    name: food.name[asked.language],
    alternatives: Arr.map(food.alternatives, (other) => ({ ...other, name: other.name[asked.language] })),
  })),
  uncertainty: 0.15,
  notFood: false,
  scale: asked.photo ? SCALE[asked.language] : '',
});
