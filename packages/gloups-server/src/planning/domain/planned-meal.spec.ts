import { describe, expect, it } from 'bun:test';
import type { PlannedMeal, PlannedMealInput } from '@gloups/contracts';
import { inputFromMeal, mealFromPlan, slotContent } from './planned-meal';

const input: PlannedMealInput = {
  date: '2026-09-10',
  mealType: 'dinner',
  title: 'Lentilles',
  totalKcal: 500,
  minutes: 30,
  ingredients: [],
};

describe('slotContent', () => {
  it('fills what the input leaves out, and clears what the slot held', () => {
    expect(slotContent(input)).toMatchObject({
      proteinG: 0,
      carbG: 0,
      fatG: 0,
      fiberG: 0,
      description: null,
      steps: [],
      doneMealId: null,
      batchId: null,
      note: null,
    });
  });
});

describe('inputFromMeal', () => {
  it('keeps the figures of the meal, with nothing to cook', () => {
    const meal = { title: 'Soupe', totalKcal: 200, proteinG: 8, carbG: 20, fatG: 6, fiberG: 4 };

    expect(inputFromMeal({ date: '2026-09-11', mealType: 'lunch' }, meal)).toEqual({
      ...meal,
      date: '2026-09-11',
      mealType: 'lunch',
      minutes: null,
      ingredients: [],
    });
  });
});

describe('mealFromPlan', () => {
  it('declares the plan as one portion with its own figures', () => {
    const plan = {
      ...slotContent(input),
      id: 'plan-1',
      date: input.date,
      mealType: input.mealType,
      proteinG: 30,
    } satisfies PlannedMeal;
    const entry = mealFromPlan(plan);

    expect(entry.title).toBe('Lentilles');
    expect(entry.mealType).toBe('dinner');
    expect(entry.items).toHaveLength(1);
    expect(entry.items[0]).toMatchObject({ quantity: 1, unit: 'portion', kcal: 500, proteinG: 30, alcoholG: 0 });
  });
});
