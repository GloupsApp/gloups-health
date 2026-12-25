import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';

import type { BodyFacts } from '../../src/rules/body.ts';
import { addDays, DAY_MS } from '../../src/rules/calendar.ts';
import type { HungerLevel } from '../../src/rules/day.ts';
import type { JournalDay, JournalMeal } from '../../src/rules/journal.ts';
import type { MealType } from '../../src/rules/meal.ts';
import type { Profile } from '../../src/rules/profile.ts';
import { progressDays, progressReport } from '../../src/rules/progress-report.ts';

/** A Wednesday. */
const TODAY = '2026-09-16';
const now = Date.UTC(2026, 8, 16, 12);
const dayAt = (back: number) => Date.UTC(2026, 8, 16) - back * DAY_MS;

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
  startedAt: dayAt(120),
  profile,
  weighIns: [],
  activity: [],
  adjustKcal: 0,
  reviewAfter: null,
  reviews: [],
};

const meal = (mealType: MealType, totalKcal: number, proteinG = 0): JournalMeal => ({
  eatenAt: 0,
  mealType,
  totalKcal,
  proteinG,
  carbG: 50,
  fatG: 10,
  fiberG: 5,
});
const day = (back: number, meals: JournalMeal[], hunger: HungerLevel | null = null): JournalDay => ({
  date: addDays(TODAY, -back),
  meals,
  hunger,
  fasted: [],
});
/** Whole days, a lunch and a dinner each. */
const whole = (from: number, to: number, kcal: number, extra: Partial<JournalDay> = {}) =>
  Array.from({ length: from - to + 1 }, (_, index) => ({
    ...day(from - index, [meal('lunch', kcal / 2, 40), meal('dinner', kcal / 2, 40)]),
    ...extra,
  }));

const report = (of: Partial<BodyFacts> = {}, days: readonly JournalDay[] = [], fixes: readonly number[] = []) =>
  progressReport({
    days,
    body: { ...body, ...of },
    portionFixes: Arr.map(fixes, (saidQuantity) => ({ saidQuantity, realQuantity: 1 })),
    now,
  });

/** A reading a day for four weeks, moving at this pace. */
const weighIns = (kgPerWeek: number, start = 75) =>
  Array.from({ length: 28 }, (_, index) => ({
    at: dayAt(27 - index) + 7 * 3_600_000,
    kg: start + (kgPerWeek * index) / 7,
  }));

describe('progressReport', () => {
  it('reads as a maintained weight without a profile', () => {
    expect(report({ profile: null })).toMatchObject({
      goal: 'maintain',
      startedOn: TODAY,
      target: null,
      noProjection: 'maintain',
      balance: null,
    });
  });

  it('says how many weigh-ins a date still needs', () => {
    expect(report({ weighIns: weighIns(-0.5).slice(-1) })).toMatchObject({
      noProjection: 'few_weights',
      weighInsMissing: 2,
    });
  });

  it('gives a date when the trend heads for the target', () => {
    const { projection, noProjection } = report({ weighIns: weighIns(-0.5) });

    expect(noProjection).toBeNull();
    expect(projection).not.toBeNull();
  });

  it('gives no date when the weight goes the wrong way, stands still, or is already there', () => {
    expect(report({ weighIns: weighIns(0.5) }).noProjection).toBe('wrong_way');
    expect(report({ weighIns: weighIns(0) }).noProjection).toBe('plateau');
    expect(report({ weighIns: weighIns(-0.5, 68) }).noProjection).toBe('reached');
  });

  it('keeps the last reading of a day, whatever order they come in', () => {
    const readings = [
      { at: dayAt(1) + 18 * 3_600_000, kg: 76 },
      { at: dayAt(1) + 7 * 3_600_000, kg: 75 },
    ];

    expect(report({ weighIns: readings }).latestKg).toBe(76);
    expect(report({ weighIns: readings }).weights).toHaveLength(1);
  });

  it('starts the road at the first reading since the account was made', () => {
    const readings = [{ at: dayAt(300), kg: 90 }, ...weighIns(-0.5, 80)];
    const { target, milestones, weights } = report({ weighIns: readings });

    expect(weights).toHaveLength(29);
    expect(target).toEqual({ kg: 70, startKg: 80, startDate: '2026-08-20' });
    expect(Arr.map(milestones, ({ kg }) => kg)).toEqual([78, 76, 74, 72]);
  });

  it('waits for ten corrections before naming a pattern', () => {
    expect(report({}, [], Arr.makeBy(9, () => 1.2)).corrections).toBeNull();
    expect(report({}, [], Arr.makeBy(10, () => 1.2)).corrections).toEqual({ count: 10, bias: 0.2, spread: 0.2 });
  });

  it('leaves out a correction nobody could have meant, and a food taken out', () => {
    expect(report({}, [], [...Arr.makeBy(9, () => 1.2), 100]).corrections).toBeNull();
    const removed = Arr.makeBy(12, () => ({ saidQuantity: 1, realQuantity: 0 }));
    expect(progressReport({ days: [], body, portionFixes: removed, now }).corrections).toBeNull();
  });

  it('checks the budget against the scale once the window is thick enough for both', () => {
    const thick = report({ weighIns: weighIns(-0.5), reviewAfter: dayAt(-3) }, whole(28, 1, 1800));

    // Each day with the weight it had, a kilo under 75 on average.
    expect(thick.balance).toMatchObject({ spentKcal: 1994, eatenKcal: 1800, expectedKgPerWeek: -0.18 });
    expect(thick.balance).toMatchObject({ observedKgPerWeek: -0.5, nextReview: '2026-09-19' });
    expect(report({ weighIns: weighIns(-0.5) }, whole(10, 1, 1800)).balance?.observedKgPerWeek).toBeNull();
    expect(report({}, whole(6, 1, 1800)).balance).toBeNull();
  });

  it('leaves today out of the week’s average, and the days ahead empty', () => {
    const { week } = report({}, [...whole(2, 1, 1800), day(0, [meal('breakfast', 300)])]);

    expect(Arr.map(week.days, ({ logged }) => logged)).toEqual([true, true, true, false, false, false, false]);
    expect(week.averageKcal).toBe(1800);
  });

  it('counts the evenings answered for, and names what the hungry ones lack', () => {
    const evenings = [
      ...Arr.map([1, 2, 3], (back) => day(back, [meal('dinner', 900)], 'hungry')),
      ...Arr.map([4, 5, 6], (back) => day(back, [meal('dinner', 900), meal('snack', 100)], 'ok')),
      day(20, [], 'veryHungry'),
    ];

    expect(report({}, evenings).hunger).toEqual({ answered: 6, hungry: 3, factor: 'snack' });
  });
});

describe('the recap of last week', () => {
  it('is none for a week with nothing logged', () => {
    expect(report().recap).toBeNull();
    expect(report({}, whole(2, 0, 1800)).recap).toBeNull();
  });

  it('reads Monday to Sunday, the moment past its share named when the week went over', () => {
    // The 7th to the 13th of September: nine to three days back.
    const { recap } = report({}, whole(9, 3, 2400));

    expect(recap).toMatchObject({
      weekOf: '2026-09-07',
      loggedDays: 7,
      completeDays: 7,
      averageKcal: 2400,
      strength: 'all_logged',
      suggestion: 'over_budget',
      suggestionMoment: 'dinner',
      hungryEvenings: 0,
    });
  });

  it('says nothing of a week too thin to read', () => {
    expect(report({}, whole(9, 7, 2400)).recap).toMatchObject({ completeDays: 3, strength: null, suggestion: null });
  });

  it('follows the trend from one Sunday to the next', () => {
    const { recap } = report({ weighIns: weighIns(-0.7) }, whole(9, 3, 1700, { hunger: 'hungry' }));

    expect(recap).toMatchObject({ trendDeltaKg: -0.7, hungryEvenings: 7, suggestion: 'hunger' });
    // The readings start on the 20th of August: the week before that has nothing to compare with.
    expect(recap?.previous).toEqual([-0.7, -0.5, null]);
  });
});

describe('the hungry evenings of the recap', () => {
  it('are those of last week alone', () => {
    const hungry = { hunger: 'hungry' } as const;
    // Sunday the 6th, Monday the 7th, Sunday the 13th, Monday the 14th.
    const days = [...whole(10, 9, 1700, hungry), ...whole(8, 4, 1700), ...whole(3, 2, 1700, hungry)];

    expect(report({}, days).recap?.hungryEvenings).toBe(2);
  });
});

describe('progressDays', () => {
  it('answers the days asked for, ending today', () => {
    const days = progressDays({ days: [], body, now, count: 3 });

    expect(Arr.map(days, ({ date }) => date)).toEqual(['2026-09-14', '2026-09-15', '2026-09-16']);
  });

  it('adds up a day and marks it logged', () => {
    const [today] = progressDays({
      days: [day(0, [meal('breakfast', 400, 20.4), meal('breakfast', 400, 20.4)])],
      body,
      now,
      count: 1,
    });

    expect(today).toMatchObject({ consumedKcal: 800, proteinG: 41, logged: true, complete: false });
  });

  it('takes a light day as whole once the missing meals are said to be skipped', () => {
    const light = { ...day(0, [meal('lunch', 400)]), fasted: ['breakfast', 'dinner'] as const };

    expect(progressDays({ days: [light], body, now, count: 1 })[0]?.complete).toBe(true);
  });
});
