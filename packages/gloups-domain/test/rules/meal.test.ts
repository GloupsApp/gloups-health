import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Schema from 'effect/Schema';
import * as Str from 'effect/String';

import {
  declared,
  type Line,
  Meal,
  mealTypeForHour,
  MealView,
  mealView,
  type Portion,
  rescaled,
  resized,
  served,
  swapped,
  toEstimation,
  totalsOf,
} from '../../src/rules/meal.ts';

const portion: Portion = {
  quantity: 200,
  unit: 'g',
  grams: 200,
  kcal: 300,
  proteinG: 10,
  carbG: 40,
  fatG: 8,
  fiberG: 4,
  alcoholG: 0,
};
const alternative = (name: string) => ({ name, kcal: 1, proteinG: 1, carbG: 1, fatG: 1, fiberG: 1, alcoholG: 0 });
const line = (name: string, extra: Partial<Line> = {}): Line => ({
  id: `meal-1.${name}`,
  name,
  hidden: false,
  confidence: 0.4,
  alternatives: [],
  portion,
  ...extra,
});
const meal: Meal = {
  id: 'meal-1',
  eatenAt: 1_789_000_000_000,
  mealType: 'lunch',
  source: 'photo',
  title: 'Déjeuner',
  model: 'a-model',
  spread: 0.2,
  scale: 'une fourchette',
  scaleFactor: 1,
  eatenShare: 1,
  photos: ['sam/meal-1/0.jpg'],
  items: [line('Riz'), line('Poulet')],
};

describe('mealTypeForHour', () => {
  it('maps the hour of the day to a meal type', () => {
    expect(mealTypeForHour(8)).toBe('breakfast');
    expect(mealTypeForHour(12)).toBe('lunch');
    expect(mealTypeForHour(16)).toBe('snack');
    expect(mealTypeForHour(20)).toBe('dinner');
  });
});

describe('totalsOf', () => {
  it('sums the lines and spreads the calories either way', () => {
    expect(totalsOf(meal)).toEqual({
      totalKcal: 600,
      kcalLow: 480,
      kcalHigh: 720,
      proteinG: 20,
      carbG: 80,
      fatG: 16,
      fiberG: 8,
      alcoholG: 0,
    });
  });

  it('keeps the width of the range when a line goes', () => {
    expect(totalsOf({ ...meal, items: [line('Riz')] })).toMatchObject({ totalKcal: 300, kcalLow: 240, kcalHigh: 360 });
  });

  it('carries no range for declared values', () => {
    expect(totalsOf({ ...meal, spread: 0 })).toMatchObject({ totalKcal: 600, kcalLow: 600, kcalHigh: 600 });
  });

  it('never goes under zero, however unsure', () => {
    expect(totalsOf({ ...meal, spread: 1.5 }).kcalLow).toBe(0);
  });

  it('adds grams to the tenth, without float dust', () => {
    const items = [line('a', { portion: { ...portion, fatG: 0.1 } }), line('b', { portion: { ...portion, fatG: 0.2 } })];
    expect(totalsOf({ ...meal, items }).fatG).toBe(0.3);
  });

  it('is still a figure for foods too big to add up, as only the model could give', () => {
    const { MAX_SAFE_INTEGER: kcal, MAX_VALUE: fatG } = Number;
    const items = Arr.makeBy(3, (at) => line(`${at}`, { portion: { ...portion, kcal, fatG } }));
    expect(Schema.is(MealView)(mealView({ ...meal, spread: 1, items }))).toBe(true);
  });
});

describe('declared', () => {
  it('leaves nothing to settle', () => {
    expect(declared({ name: 'Riz', hidden: false, portion })).toEqual({
      name: 'Riz',
      hidden: false,
      portion,
      confidence: 1,
      alternatives: [],
    });
  });
});

describe('resized', () => {
  it('scales everything when more of the same was eaten', () => {
    expect(resized(portion, 300, undefined)).toMatchObject({
      quantity: 300,
      unit: 'g',
      grams: 300,
      kcal: 450,
      proteinG: 15,
    });
  });

  it('keeps the values when the same portion is said in other words', () => {
    expect(resized(portion, 3, 'carrés')).toEqual({ ...portion, quantity: 3, unit: 'carrés' });
  });

  it('scales when the unit is named but unchanged', () => {
    expect(resized(portion, 100, 'g')).toMatchObject({ quantity: 100, grams: 100, kcal: 150 });
  });

  it('keeps the values of a portion that had no quantity to scale from', () => {
    expect(resized({ ...portion, quantity: 0 }, 2, undefined)).toEqual({ ...portion, quantity: 2 });
  });
});

describe('rescaled', () => {
  it('moves the figures and leaves the portion as named', () => {
    expect(rescaled(portion, 0.5)).toMatchObject({ quantity: 200, grams: 200, kcal: 150, proteinG: 5 });
  });
});

describe('served', () => {
  it('moves the portion with the figures', () => {
    expect(served(portion, 0.5)).toMatchObject({ quantity: 100, grams: 100, kcal: 150 });
  });

  it('keeps an unweighed portion unweighed', () => {
    expect(served({ ...portion, grams: null }, 0.5).grams).toBeNull();
  });
});

describe('swapped', () => {
  const beer = line('Bière', { alternatives: [alternative('Cidre'), alternative('Vin')] });

  it('takes the values of the alternative, for the same quantity, and is settled', () => {
    expect(swapped(beer, 'Vin')).toMatchObject({
      id: beer.id,
      name: 'Vin',
      confidence: 1,
      portion: { quantity: 200, unit: 'g', grams: 200, kcal: 1, proteinG: 1 },
    });
  });

  it('makes the line replaced the way back', () => {
    const wine = swapped(beer, 'Vin');
    expect(Arr.map(wine?.alternatives ?? [], ({ name }) => name)).toEqual(['Cidre', 'Bière']);
    expect(wine === null ? null : swapped(wine, 'Bière')?.portion).toEqual(portion);
  });

  it('is nothing for a name the line does not offer', () => {
    expect(swapped(beer, 'Eau')).toBeNull();
  });
});

describe('toEstimation', () => {
  it('hands the lines back in order, with no gram count as zero', () => {
    const estimation = toEstimation({
      ...meal,
      items: [line('Premier'), line('Second', { portion: { ...portion, grams: null } })],
    });

    expect(estimation.mealType).toBe('lunch');
    expect(Arr.map(estimation.items, ({ name, grams }) => [name, grams])).toEqual([
      ['Premier', 200],
      ['Second', 0],
    ]);
    expect(estimation.items[0]).toMatchObject({ quantity: 200, unit: 'g', kcal: 300, ciqualCode: null });
  });
});

describe('mealView', () => {
  it('gives the totals, and each line flat', () => {
    const view = mealView(meal);

    expect(view).toMatchObject({ id: 'meal-1', hasPhoto: true, photos: ['sam/meal-1/0.jpg'], totalKcal: 600 });
    expect(view.items[0]).toEqual({
      id: 'meal-1.Riz',
      name: 'Riz',
      hidden: false,
      confidence: 0.4,
      alternatives: [],
      ...portion,
    });
    expect(Schema.is(MealView)(view)).toBe(true);
  });

  it('says so when there is no photo', () => {
    expect(mealView({ ...meal, photos: [] }).hasPhoto).toBe(false);
  });
});

describe('Meal', () => {
  it('holds a meal kept under older rules: a long name, a long unit, an empty title', () => {
    const old = {
      ...meal,
      title: '',
      items: [line(Str.repeat('x', 200), { portion: { ...portion, unit: Str.repeat('y', 60), quantity: 0 } })],
    };
    expect(Schema.is(Meal)(old)).toBe(true);
  });
});
