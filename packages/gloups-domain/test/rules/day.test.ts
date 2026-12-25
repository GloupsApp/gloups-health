import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Schema from 'effect/Schema';

import type { BodyFacts, Review } from '../../src/rules/body.ts';
import { addDays, DAY_MS } from '../../src/rules/calendar.ts';
import { type DayFacts, dayObjectives, DaySummary, daySummary } from '../../src/rules/day.ts';
import { declared, type Meal, type MealType } from '../../src/rules/meal.ts';
import { planOf } from '../../src/rules/planned.ts';
import type { Profile } from '../../src/rules/profile.ts';
import days from './golden/days.json' with { type: 'json' };
import { generatedDays } from './golden/generated-days.ts';
import { shown } from './golden/shown.ts';

const TODAY = '2026-09-16';
/** An hour of that day in Paris, at UTC+2. */
const at = (hour: number) => Date.UTC(2026, 8, 16, hour - 2);

const profile: Profile = {
  sex: 'female',
  birthYear: 1990,
  heightCm: 168,
  weightKg: 75,
  activityLevel: 'light',
  goal: 'lose',
  rateKgPerWeek: 0.25,
  targetWeightKg: 70,
  timeZone: 'Europe/Paris',
  expecting: false,
  skippedMoments: [],
};
const body: BodyFacts = {
  startedAt: at(12) - 120 * DAY_MS,
  profile,
  weighIns: [],
  activity: [],
  adjustKcal: 0,
  reviewAfter: null,
  reviews: [],
};
const empty: DayFacts = { meals: [], reading: [], plans: [], hunger: null, fasted: [] };

const meal = (mealType: MealType, hour: number, kcal: number, grams = 0): Meal => ({
  id: `${mealType}-${hour}`,
  eatenAt: at(hour),
  mealType,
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
      id: `${mealType}-${hour}.0`,
      ...declared({
        name: 'Repas',
        hidden: false,
        portion: {
          quantity: 1,
          unit: 'portion',
          grams: null,
          kcal,
          proteinG: grams,
          carbG: grams,
          fatG: grams,
          fiberG: grams,
          alcoholG: 0,
        },
      }),
    },
  ],
});
const review: Review = {
  at: at(8),
  deltaKcal: -150,
  budgetKcal: 1550,
  observedKgPerWeek: 0,
  askedKgPerWeek: -0.25,
  daysLogged: 28,
  weighIns: 12,
  hungryDays: 0,
  verdict: 'adjusted',
  acknowledged: false,
  undoneAt: null,
};

const summary = (day: Partial<DayFacts>, { of = body, date = TODAY, now = at(12) } = {}) =>
  daySummary({ date, day: { ...empty, ...day }, body: of, now });

describe('daySummary', () => {
  it.each(Arr.map(generatedDays, (one, index) => [index + 1, one] as const))(
    'shows generated day %i as it was shown before the rebuild',
    (number, one) => {
      const result = daySummary(one);

      expect(shown(result)).toEqual(days[number - 1]);
      expect(Schema.is(DaySummary)(result)).toBe(true);
    },
  );

  it('compares every kind of day: measured or not, with a watch’s habits or not, asked about or not', () => {
    const kinds = new Set(Arr.map(days, (day) => `${day.objectiveSource} ${day.usualSource} ${day.asksHunger}`));

    expect(days).toHaveLength(200);
    expect(kinds.size).toBe(8);
  });

  it('carries what is still planned, and drops a plan already eaten', () => {
    const plans = [
      { mealType: 'dinner' as const, ...planOf({ title: 'Cabillaud', totalKcal: 512 }) },
      { mealType: 'lunch' as const, ...planOf({ title: 'Lentilles', totalKcal: 480, doneMealId: 'lunch-12' }) },
    ];
    const result = summary({ plans, meals: [meal('lunch', 12, 480)] });

    expect(result.plannedKcal).toBe(512);
    expect(Arr.map(result.planned, ({ title }) => title)).toEqual(['Cabillaud']);
    expect(result.remainingKcal).toBe(result.budgetKcal - 480);
  });

  it('lists the plans in the order of the day, whatever order they were made in', () => {
    const plans = Arr.map(['snack', 'dinner', 'breakfast', 'lunch'] as const, (mealType) => ({
      mealType,
      ...planOf({ title: mealType, totalKcal: 500 }),
    }));

    expect(Arr.map(summary({ plans }).planned, ({ title }) => title)).toEqual([
      'breakfast',
      'lunch',
      'dinner',
      'snack',
    ]);
  });

  it('lists the meals in the order they were eaten', () => {
    const result = summary({ meals: [meal('dinner', 20, 1), meal('breakfast', 8, 1), meal('lunch', 12, 1)] });

    expect(Arr.map(result.meals, ({ mealType }) => mealType)).toEqual(['breakfast', 'lunch', 'dinner']);
  });

  it('counts the plates still being read, not those that failed', () => {
    const result = summary({ reading: [{ failed: null }, { failed: 'ai_failed' }], meals: [meal('lunch', 12, 420)] });

    expect(result.pendingCount).toBe(1);
    expect(result.consumedKcal).toBe(420);
  });

  it('reports a negative remainder rather than clamping to zero', () => {
    const { budgetKcal, remainingKcal } = summary({ meals: [meal('lunch', 12, 3000)] });

    expect(remainingKcal).toBe(budgetKcal - 3000);
    expect(remainingKcal).toBeLessThan(0);
  });

  it('adds grams up to the tenth, without float dust', () => {
    const { protein, carb, fat, fiber } = summary({ meals: [meal('lunch', 12, 100, 0.1), meal('dinner', 19, 200, 0.2)] });

    expect(Arr.map([protein, carb, fat, fiber], ({ consumedG }) => consumedG)).toEqual([0.3, 0.3, 0.3, 0.3]);
  });

  it('stands in for a profile not given yet, on the clock of Paris', () => {
    const activity = [{ date: TODAY, activeKcal: 300, steps: 5000 }];
    const result = summary({}, { of: { ...body, profile: null, activity } });

    expect(result).toMatchObject({
      budgetKcal: 2300,
      activeKcal: 300,
      steps: 5000,
      objectiveSource: 'measured',
      protein: { targetG: 100 },
    });
  });
});

describe('daySummary of a past day', () => {
  const lighter: BodyFacts = {
    ...body,
    weighIns: [
      { at: at(8) - 40 * DAY_MS, kg: 90 },
      { at: at(8), kg: 75 },
    ],
    adjustKcal: -150,
    reviews: [review],
  };

  it('is read with the body and the corrections it had', () => {
    const past = summary({}, { of: lighter, date: '2026-09-10' });
    const today = summary({}, { of: lighter });

    // 15 kg at 10 kcal a kilo.
    expect(past.restingKcal - today.restingKcal).toBe(150);
    expect(past.adjustKcal).toBe(0);
    expect(today.adjustKcal).toBe(-150);
  });

  it('tells of a review only today', () => {
    expect(summary({}, { of: lighter }).adjustment).toMatchObject({ deltaKcal: -150, verdict: 'adjusted' });
    expect(summary({}, { of: lighter }).adjustment).not.toHaveProperty('acknowledged');
    expect(summary({}, { of: lighter, date: '2026-09-10' }).adjustment).toBeNull();
  });

  it('drops a cut, and the news of it, for someone who is expecting since', () => {
    const maintains: Profile = { ...profile, goal: 'maintain', rateKgPerWeek: 0, targetWeightKg: null };
    const today = (expecting: boolean) =>
      summary({}, { of: { ...lighter, profile: { ...maintains, expecting } } });

    expect(today(true).budgetKcal - today(false).budgetKcal).toBe(150);
    expect(today(true)).toMatchObject({ adjustKcal: 0, adjustment: null });
    expect(today(false)).toMatchObject({ adjustKcal: -150, adjustment: { deltaKcal: -150 } });
  });

  it('reads a day to come with today’s body', () => {
    expect(summary({}, { of: lighter, date: '2026-09-20' }).restingKcal).toBe(summary({}, { of: lighter }).restingKcal);
  });
});

describe('the evening question', () => {
  const asks = (hour: number, day: Partial<DayFacts> = {}, skippedMoments: MealType[] = []) =>
    summary(day, { now: at(hour), of: { ...body, profile: { ...profile, skippedMoments } } }).asksHunger;

  it('waits for dinner, then asks', () => {
    expect(asks(20, { meals: [meal('lunch', 12, 600)] })).toBe(false);
    expect(asks(20, { meals: [meal('lunch', 12, 600), meal('dinner', 19, 600)] })).toBe(true);
  });

  it('asks after lunch when dinner is usually skipped, or was today', () => {
    expect(asks(12, {}, ['dinner'])).toBe(false);
    expect(asks(13, { meals: [meal('lunch', 12, 600)] }, ['dinner'])).toBe(true);
    expect(asks(13, { meals: [meal('lunch', 12, 600)], fasted: ['dinner'] })).toBe(true);
  });

  it('asks late in the evening even with nothing noted, and not a minute before', () => {
    expect(summary({}, { now: at(21) - 1 }).asksHunger).toBe(false);
    expect(asks(21)).toBe(true);
  });

  it('never asks twice, nor about another day', () => {
    expect(asks(22, { hunger: 'hungry' })).toBe(false);
    expect(summary({}, { now: at(22), date: '2026-09-10' }).asksHunger).toBe(false);
  });
});

describe('dayObjectives', () => {
  it('gives each day the objective of the body it had, the first reading standing for the days before it', () => {
    const weighIns = [
      { at: at(8) - 10 * DAY_MS, kg: 90 },
      { at: at(8) - 5 * DAY_MS, kg: 80 },
    ];
    const dates = Arr.map([-20, -7, -2, 0], (days) => addDays(TODAY, days));
    const objectives = dayObjectives({ body: { ...body, weighIns }, dates, now: at(12) });

    const kcal = (weightKg: number) =>
      summary({}, { of: { ...body, profile: { ...profile, weightKg } } }).budgetKcal;
    expect(objectives).toEqual({
      '2026-08-27': kcal(90),
      '2026-09-09': kcal(90),
      '2026-09-14': kcal(80),
      '2026-09-16': kcal(75),
    });
  });

  it('counts what a watch recorded today, not a reading dated tomorrow', () => {
    const tomorrow = addDays(TODAY, 1);
    const objectives = (activity: BodyFacts['activity']) =>
      dayObjectives({ body: { ...body, activity }, dates: [TODAY, tomorrow], now: at(12) });
    const still = objectives([]);
    const moved = objectives(Arr.map([TODAY, tomorrow], (date) => ({ date, activeKcal: 1500, steps: 0 })));

    expect(moved[TODAY]).toBeGreaterThan(still[TODAY] ?? 0);
    expect(moved[tomorrow]).toBe(still[tomorrow]);
  });

  it('has none to give without a profile', () => {
    expect(dayObjectives({ body: { ...body, profile: null }, dates: [TODAY], now: at(12) })).toEqual({});
  });
});
