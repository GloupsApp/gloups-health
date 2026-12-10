import { parse } from './schema';
import { mealTypeForHour, mealSchema } from './meal';

describe('mealTypeForHour', () => {
  it('maps the hour of the day to a meal type', () => {
    expect(mealTypeForHour(8)).toBe('breakfast');
    expect(mealTypeForHour(12)).toBe('lunch');
    expect(mealTypeForHour(16)).toBe('snack');
    expect(mealTypeForHour(20)).toBe('dinner');
  });
});

describe('mealSchema', () => {
  it('coerces an ISO string into a date', () => {
    const parsed = parse(mealSchema, {
      id: 'm1',
      eatenAt: '2026-09-09T08:10:00.000Z',
      mealType: 'breakfast',
      source: 'photo',
      status: 'analyzed',
      title: 'Porridge banane',
      totalKcal: 420,
      kcalLow: 380,
      kcalHigh: 470,
      proteinG: 12,
      carbG: 60,
      fatG: 14,
      items: [],
    });
    expect(parsed.eatenAt).toBeInstanceOf(Date);
  });

  it('rejects a negative calorie count', () => {
    expect(() =>
      parse(mealSchema, {
        id: 'm1',
        eatenAt: '2026-09-09T08:10:00.000Z',
        mealType: 'breakfast',
        source: 'photo',
        status: 'analyzed',
        title: 'Porridge',
        totalKcal: -1,
        kcalLow: 0,
        kcalHigh: 0,
        proteinG: 0,
        carbG: 0,
        fatG: 0,
        items: [],
      }),
    ).toThrow();
  });
});
