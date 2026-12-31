import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';

import type { BodyFacts } from '../../src/rules/body.ts';
import { type DaySummary, daySummary } from '../../src/rules/day.ts';
import { declared, type Meal, type MealType } from '../../src/rules/meal.ts';
import { planOf } from '../../src/rules/planned.ts';
import { ceilingKcal, slotTarget } from '../../src/rules/slot-target.ts';

const PARIS = 'Europe/Paris';
const TODAY = '2026-09-16';
/** An hour of that day in Paris, at UTC+2. */
const at = (hour: number) => Date.UTC(2026, 8, 16, hour - 2);
const nobody: BodyFacts = {
  startedAt: 0,
  profile: null,
  weighIns: [],
  activity: [],
  adjustKcal: 0,
  reviewAfter: null,
  reviews: [],
};
const lunch: Meal = {
  id: 'lunch',
  eatenAt: at(12),
  mealType: 'lunch',
  source: 'text',
  title: 'Repas',
  model: null,
  spread: 0,
  scale: null,
  scaleFactor: 1,
  eatenShare: 1,
  photos: [],
  items: [
    {
      id: 'lunch.0',
      ...declared({
        name: 'Repas',
        hidden: false,
        portion: {
          quantity: 1,
          unit: 'portion',
          grams: null,
          kcal: 560,
          proteinG: 0,
          carbG: 0,
          fatG: 0,
          fiberG: 0,
          alcoholG: 0,
        },
      }),
    },
  ],
};
/** A day of 2000 kcal, with this already planned, fasted or eaten. */
const summary = (
  planned: readonly MealType[] = [],
  fasted: readonly MealType[] = [],
  meals: readonly Meal[] = [],
): DaySummary =>
  daySummary({
    date: TODAY,
    day: {
      meals,
      reading: [],
      plans: Arr.map(planned, (mealType) => ({ mealType, ...planOf({ title: mealType, totalKcal: 500 }) })),
      hunger: null,
      fasted,
    },
    body: nobody,
    now: at(8),
  });
const target = (mealType: MealType, of: DaySummary, hour = 8, extra: { date?: string; planning?: MealType[] } = {}) =>
  slotTarget({ summary: of, date: TODAY, mealType, now: at(hour), timeZone: PARIS, skipped: [], ...extra });

describe('slotTarget', () => {
  it('gives a meal its part of an empty day, macros included', () => {
    expect(target('dinner', summary())).toEqual({
      remainingKcal: 2000,
      kcal: 540,
      proteinG: 27,
      carbG: 67.5,
      fatG: 70 * 0.27,
      fiberG: 30 * 0.27,
    });
  });

  it('shares what is left among the moments not eaten yet', () => {
    // 1440 kcal for breakfast, dinner, a snack and the extras, without lunch's part.
    expect(target('dinner', summary([], [], [lunch])).kcal).toBe(540);
  });

  it('counts the meal being replaced back in', () => {
    expect(target('dinner', summary(['dinner'])).remainingKcal).toBe(2000);
    expect(target('lunch', summary(['dinner'])).remainingKcal).toBe(1500);
  });

  it('shares what the moments behind the clock did not take', () => {
    expect(target('dinner', summary(), 19).kcal).toBeGreaterThan(target('dinner', summary(), 8).kcal);
    // Tomorrow, no moment is behind.
    expect(target('dinner', summary(), 19, { date: '2026-09-17' }).kcal).toBe(540);
  });

  it('leaves room for the moments planned in the same breath', () => {
    const lunchToo = target('dinner', summary(['lunch']), 8, { planning: ['lunch', 'dinner'] });

    expect(lunchToo.kcal).toBeLessThan(target('dinner', summary(['lunch'])).kcal);
  });

  it('gives a fast’s part to the meals that are eaten', () => {
    expect(target('dinner', summary([], ['breakfast'])).kcal).toBeGreaterThan(540);
  });
});

describe('ceilingKcal', () => {
  it('lets a meal go a tenth past its part, never past the day', () => {
    const dinner = target('dinner', summary());

    expect(ceilingKcal(dinner)).toBe(594);
    expect(ceilingKcal({ ...dinner, kcal: 1950 })).toBe(2000);
  });
});
