import { mealTargetKcal } from './planned';
import type { MealType } from './meal';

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
