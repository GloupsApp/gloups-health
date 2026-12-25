import { describe, expect, it } from 'bun:test';
import { Array as Arr, Effect, String as Str } from 'effect';

import { foodTable, ground, groundItem, searchFoods } from '../../src/meals/food-table.ts';
import type { PhotoItem } from '../../src/meals/shape.ts';

/** What the tool tells the model. */
const lookUp = (language: 'en' | 'fr', names: readonly string[]) =>
  foodTable(language).run({ names }, 'toolu_1').pipe(Effect.runPromise);

describe('searching the table', () => {
  it('finds a cooked food from plain words, accents or not', () => {
    expect(searchFoods('patate douce cuite', 'fr')[0]?.name).toBe('Patate douce, cuite');
  });

  it('prefers the plain entry among names that match every word', () => {
    expect(searchFoods('riz blanc cuit', 'fr')[0]?.name).toBe('Riz blanc, cuit, non salé');
  });

  it('reads the feta the model spells its own way', () => {
    expect(Arr.some(searchFoods('féta émiettée', 'fr'), (food) => /feta/i.test(food.name))).toBe(true);
  });

  it('carries the figures per hundred grams, and both names', () => {
    expect(searchFoods('riz blanc cuit', 'fr')[0]).toMatchObject({
      code: 9104,
      nameEn: 'Rice, cooked, unsalted',
      kcal: 145,
      carbG: 31.8,
    });
  });

  it('carries no food it would ground to zero', () => {
    const found = searchFoods('vin doux', 'fr');
    expect(found).toHaveLength(4);
    expect(Arr.every(found, (food) => food.kcal > 0)).toBe(true);
  });

  it('keeps the French order as it was measured', () => {
    expect(Arr.map(searchFoods('beurre', 'fr'), (food) => food.code)).toEqual([20195, 16400, 16403, 16030]);
  });

  it('finds nothing in words that name nothing', () => {
    expect(searchFoods('…', 'fr')).toEqual([]);
    expect(searchFoods('of the', 'en')).toEqual([]);
  });
});

describe('searching the table in English', () => {
  it('finds a cooked food from its English name', () => {
    expect(searchFoods('cooked sweet potato', 'en')[0]).toMatchObject({ code: 4102, nameEn: 'Sweet potato, cooked' });
  });

  it('reads past the little words of an English name', () => {
    expect(searchFoods('a glass of the whole milk', 'en')[0]?.nameEn).toBe('Milk, whole, UHT');
  });

  it('falls back on the French names when no English one is close', () => {
    expect(searchFoods('patate douce cuite', 'en')[0]?.code).toBe(4102);
  });

  it('puts the food itself before dishes made with it', () => {
    expect(searchFoods('butter', 'en')[0]?.nameEn).toMatch(/^Butter,/);
    expect(Arr.every(searchFoods('cooked rice', 'en'), (food) => Str.startsWith(food.nameEn, 'Rice'))).toBe(true);
  });
});

describe('the lookup the model may make', () => {
  it('answers in French with a few entries for each name', () =>
    lookUp('fr', ['patate douce cuite', 'zzzz']).then((text) => {
      expect(text).toContain('patate douce cuite:\n  - code 4102: Patate douce, cuite (63 kcal');
      expect(text).toContain('pour 100 g)');
      expect(text).toEndWith('\nzzzz: rien de proche dans Ciqual');
    }));

  it('answers in English to someone who reads it', () =>
    lookUp('en', ['cooked sweet potato', 'zzzz']).then((text) => {
      expect(text).toContain('code 4102: Sweet potato, cooked (63 kcal, 1.69 g protein');
      expect(text).toContain('per 100 g)');
      expect(text).toEndWith('\nzzzz: nothing close in Ciqual');
    }));
});

/** A photo line matched to white rice, its figures left to the table. */
const rice: PhotoItem = {
  name: 'Riz blanc',
  quantity: 200,
  unit: 'g',
  grams: 200,
  ciqualCode: 9104,
  hidden: false,
  kcal: null,
  proteinG: null,
  carbG: null,
  fatG: null,
  fiberG: null,
  alcoholG: null,
  alternatives: [],
  confidence: 0.9,
};
const guess = { kcal: 300, proteinG: 6, carbG: 65, fatG: 1, fiberG: 2, alcoholG: 0 };

describe('grounding an estimation', () => {
  it('fills the figures a photo leaves to the table', () => {
    expect(groundItem(rice, 'fr')).toEqual({
      ...rice,
      kcal: 290,
      proteinG: 5.8,
      carbG: 63.6,
      fatG: 0.8,
      fiberG: 1.6,
      alcoholG: 0,
    });
  });

  it('prefers the table to what the model guessed', () => {
    expect(groundItem({ ...rice, ...guess }, 'fr').kcal).toBe(290);
  });

  it('keeps the guess when no code was given', () => {
    const guessed = { ...rice, ...guess, ciqualCode: null };
    expect(groundItem(guessed, 'fr')).toEqual(guessed);
  });

  it('drops a code the table does not know and keeps the guess', () => {
    const unknown = { ...rice, ...guess, ciqualCode: 99_999_999 };
    expect(groundItem(unknown, 'fr')).toEqual({ ...unknown, ciqualCode: null });
  });

  it('keeps the guess for a food nothing weighed', () => {
    const unweighed = { ...rice, ...guess, grams: 0 };
    expect(groundItem(unweighed, 'fr')).toEqual(unweighed);
  });

  it('takes the nearest food by its name when the code is made up, and says it is a doubt', () => {
    expect(groundItem({ ...rice, ciqualCode: 99_999_999, name: 'Riz blanc cuit' }, 'fr')).toMatchObject({
      ciqualCode: 9104,
      kcal: 290,
      confidence: 0.25,
    });
    expect(groundItem({ ...rice, ciqualCode: null, name: 'Cooked white rice' }, 'en').kcal).toBeGreaterThan(200);
  });

  it('shows a line that no food is near as a doubt, not as nothing', () => {
    expect(groundItem({ ...rice, ciqualCode: 99_999_999, name: 'zzzz' }, 'fr')).toMatchObject({
      ciqualCode: null,
      kcal: 0,
      confidence: 0.25,
    });
  });
  it('goes line by line, and leaves the rest of the meal as it was', () => {
    const meal = { title: 'Riz', mealType: 'lunch', uncertainty: 0.1, notFood: false, scale: '' } as const;
    expect(ground({ ...meal, items: [rice, { ...rice, grams: 100 }] }, 'fr')).toEqual({
      ...meal,
      items: [groundItem(rice, 'fr'), groundItem({ ...rice, grams: 100 }, 'fr')],
    });
  });
});
