import { describe, expect, it } from '@effect/vitest';

import type { MealType } from '../../src/rules/meal.ts';
import { foodFromPlan, mealTargetKcal, planFromMeal, planOf } from '../../src/rules/planned.ts';

describe('mealTargetKcal', () => {
  const day = { budgetKcal: 2000, remainingKcal: 2000, settled: [] as MealType[], skipped: [] as MealType[] };

  it('gives a dinner its part of an empty day, leaving room for dessert and extras', () => {
    expect(mealTargetKcal({ ...day, mealType: 'dinner' })).toBe(540);
    expect(mealTargetKcal({ ...day, mealType: 'snack' })).toBe(200);
  });

  it('spreads a meal usually skipped over the others', () => {
    expect(mealTargetKcal({ ...day, mealType: 'lunch', skipped: ['breakfast'] })).toBe(700);
  });

  it('gives the last meal what is left, minus the dessert', () => {
    expect(mealTargetKcal({ ...day, remainingKcal: 900, settled: ['breakfast', 'lunch'], mealType: 'dinner' })).toBe(467);
  });

  it('never promises the open moments more than the day has left', () => {
    // A morning gone without breakfast: lunch and dinner share its part, they do not each take it.
    const morning = { ...day, remainingKcal: 1950, settled: ['breakfast'] as MealType[] };
    const lunch = mealTargetKcal({ ...morning, mealType: 'lunch' });
    const dinner = mealTargetKcal({ ...morning, mealType: 'dinner' });
    const snack = mealTargetKcal({ ...morning, mealType: 'snack' });
    expect(lunch).toBe(683);
    expect(lunch + dinner + snack).toBeLessThanOrEqual(1950);
  });

  it('never lets a snack grow past its part', () => {
    expect(
      mealTargetKcal({ ...day, remainingKcal: 900, settled: ['breakfast', 'lunch', 'dinner'], mealType: 'snack' }),
    ).toBe(200);
  });
});

describe('mealTargetKcal past the budget', () => {
  it('asks nothing of a meal once the day is spent', () => {
    expect(
      mealTargetKcal({ budgetKcal: 2000, remainingKcal: -300, settled: [], skipped: [], mealType: 'dinner' }),
    ).toBe(0);
  });
});

describe('planOf', () => {
  it('fills what is left out, and starts from an empty slot', () => {
    expect(planOf({ title: 'Lentilles', totalKcal: 500 })).toEqual({
      title: 'Lentilles',
      totalKcal: 500,
      proteinG: 0,
      carbG: 0,
      fatG: 0,
      fiberG: 0,
      minutes: null,
      ingredients: [],
      description: null,
      steps: [],
      doneMealId: null,
      batchId: null,
      note: null,
    });
  });
});

describe('planFromMeal', () => {
  it('keeps the figures of the meal and nothing else of it', () => {
    const figures = { title: 'Soupe', totalKcal: 200, proteinG: 8, carbG: 20, fatG: 6, fiberG: 4 };
    const meal = { id: 'meal-1', ...figures };

    expect(planFromMeal(meal)).toEqual(planOf(figures));
  });
});

describe('foodFromPlan', () => {
  it('declares the plan as one portion with its own figures', () => {
    expect(foodFromPlan(planOf({ title: 'Lentilles', totalKcal: 500, proteinG: 30 }))).toMatchObject({
      name: 'Lentilles',
      confidence: 1,
      portion: { quantity: 1, unit: 'portion', grams: null, kcal: 500, proteinG: 30, alcoholG: 0 },
    });
  });
});
