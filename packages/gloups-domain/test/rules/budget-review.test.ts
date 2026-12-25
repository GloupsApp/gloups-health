import { describe, expect, it } from '@effect/vitest';
import * as Arr from 'effect/Array';
import * as Schema from 'effect/Schema';

import { type BodyFacts, Verdict } from '../../src/rules/body.ts';
import { reviewBudget, reviewSchedule } from '../../src/rules/budget-review.ts';
import { DAY_MS, utcDay } from '../../src/rules/calendar.ts';
import type { JournalDay } from '../../src/rules/journal.ts';
import { MIN_BUDGET_KCAL } from '../../src/rules/nutrition.ts';
import type { Profile } from '../../src/rules/profile.ts';

const now = Date.UTC(2026, 8, 30, 12);
const profile: Profile = {
  sex: 'female',
  weightKg: 75,
  heightCm: 168,
  birthYear: 1990,
  activityLevel: 'light',
  goal: 'lose',
  rateKgPerWeek: 0.25,
  targetWeightKg: null,
  timeZone: 'Europe/Paris',
  expecting: false,
  skippedMoments: [],
};
const account: BodyFacts = {
  startedAt: now - 120 * DAY_MS,
  profile,
  weighIns: [],
  activity: [],
  adjustKcal: 0,
  reviewAfter: now - DAY_MS,
  reviews: [],
};

interface Weeks {
  readonly days: readonly JournalDay[];
  readonly weighIns: BodyFacts['weighIns'];
}

/** Twenty-eight full days at this intake, with a scale moving at this pace. */
function weeks(kcalPerDay: number, kgPerWeek: number, hungry = 0): Weeks {
  const instants = Array.from({ length: 28 }, (_, back) => now - (back + 1) * DAY_MS);
  return {
    weighIns: Arr.map(instants, (at, back) => ({ at, kg: 75 + (kgPerWeek * (27 - back)) / 7 })),
    days: Arr.map(instants, (eatenAt, back) => ({
      date: utcDay(eatenAt),
      meals: Arr.map(['breakfast', 'lunch', 'dinner'] as const, (mealType) => ({
        eatenAt,
        mealType,
        totalKcal: kcalPerDay / 3,
        proteinG: 0,
        carbG: 0,
        fatG: 0,
        fiberG: 0,
      })),
      hunger: back >= 10 ? null : back < hungry ? 'hungry' : 'ok',
      fasted: [],
    })),
  };
}

const review = ({ days, weighIns }: Weeks, who: Profile = profile, adjustKcal = 0) =>
  reviewBudget({ body: { ...account, weighIns, profile: who, adjustKcal }, days, now });

describe('reviewSchedule', () => {
  it('waits a full window past the settling week before the first review', () => {
    expect(reviewSchedule({ body: { startedAt: now, reviewAfter: null }, now }).due).toBe(now + 35 * DAY_MS);
  });

  it('never reads the settling week', () => {
    const young = { ...account, startedAt: now - 20 * DAY_MS };

    expect(reviewSchedule({ body: young, now }).windowDays).toBe(13);
  });
});

describe('reviewBudget', () => {
  it('has nothing to say before it is due, and speaks from that instant', () => {
    const { days, weighIns } = weeks(2400, 0.75);
    const due = (reviewAfter: number) => reviewBudget({ body: { ...account, weighIns, reviewAfter }, days, now });

    expect(due(now + 1)).toBeNull();
    expect(due(now)?.verdict).not.toBeNull();
  });

  it('looks again tomorrow for someone without a profile', () => {
    expect(reviewBudget({ body: { ...account, profile: null, adjustKcal: -150 }, days: [], now })).toEqual({
      reviewAfter: now + DAY_MS,
      verdict: null,
      adjustKcal: -150,
    });
  });

  it('says nothing and looks again tomorrow when no day is logged', () => {
    expect(review({ ...weeks(1725, -0.25), days: [] }, profile, -150)).toEqual({
      reviewAfter: now + DAY_MS,
      verdict: null,
      adjustKcal: -150,
    });
  });

  it('needs three days in four logged whole', () => {
    const window = weeks(2400, 0.75);
    const loggedWhole = (count: number) =>
      review({
        ...window,
        days: Arr.map(window.days, (day, back) => (back < count ? day : { ...day, meals: day.meals.slice(0, 1) })),
      });

    expect(loggedWhole(20)).toEqual({ reviewAfter: now + DAY_MS, verdict: null, adjustKcal: 0 });
    expect(loggedWhole(21)?.verdict).toMatchObject({ verdict: 'adjusted', daysLogged: 21 });
  });

  it('says nothing and looks again tomorrow when too few weigh-ins exist', () => {
    const window = weeks(1725, -0.25);

    expect(review({ ...window, weighIns: window.weighIns.slice(0, 9) })).toMatchObject({
      reviewAfter: now + DAY_MS,
      verdict: null,
    });
  });

  it('reads nothing from before the window, however much it is given', () => {
    const window = weeks(2400, 0.75);
    const long = {
      weighIns: [...window.weighIns, { at: now - 29 * DAY_MS, kg: 300 }],
      days: [
        ...window.days,
        ...Arr.map(window.days, (day) => ({
          ...day,
          date: utcDay(Date.parse(day.date) - 40 * DAY_MS),
          meals: Arr.map(day.meals, (meal) => ({ ...meal, eatenAt: meal.eatenAt - 40 * DAY_MS, totalKcal: 9000 })),
          hunger: 'veryHungry' as const,
        })),
      ],
    };

    expect(review(long)).toEqual(review(window));
  });

  it('never moves the budget by more than two hundred calories at a time', () => {
    const outcome = review(weeks(2400, 0.75));

    expect(outcome?.verdict?.verdict).toBe('adjusted');
    expect(outcome?.adjustKcal).toBe(outcome?.verdict?.deltaKcal);
    expect(Math.abs(outcome?.adjustKcal ?? 0)).toBeLessThanOrEqual(200);
  });

  it('asks for less when the scale refuses to fall', () => {
    expect(review(weeks(2400, 0.75))?.verdict?.deltaKcal).toBeLessThan(0);
  });

  it('gives more when the weight falls far faster than asked', () => {
    expect(review(weeks(1700, -1.4))?.verdict?.deltaKcal).toBeGreaterThan(0);
  });

  it('gives no verdict to someone expecting, whose weight has reasons of its own', () => {
    const who: Profile = { ...profile, goal: 'maintain', rateKgPerWeek: 0, expecting: true };

    for (const window of [weeks(2400, 0.75), weeks(1700, -1.4)]) {
      expect(review(window, who, -200)).toEqual({
        reviewAfter: now + 14 * DAY_MS,
        verdict: null,
        adjustKcal: -200,
      });
      expect(review(window, { ...who, expecting: false })?.verdict).not.toBeNull();
    }
  });

  it('leaves the budget alone when the weight obeys', () => {
    expect(review(weeks(1725, -0.25))).toEqual({ reviewAfter: now + 14 * DAY_MS, verdict: null, adjustKcal: 0 });
  });

  it('never cuts past a quarter of what the person spends', () => {
    expect(review(weeks(1800, 0.5), { ...profile, rateKgPerWeek: 0.5 })?.verdict).toBeNull();
  });

  it('announces no cut that the floors would turn into a raise', () => {
    // Past corrections already took this day under the least the review may ask for.
    expect(review(weeks(1800, 0.75), profile, -550)).toEqual({
      reviewAfter: now + 14 * DAY_MS,
      verdict: null,
      adjustKcal: -550,
    });
  });

  it('never prescribes under the floor', () => {
    const budget = review(weeks(2400, 0.75), profile, -550)?.verdict?.budgetKcal;

    expect(budget === undefined || budget >= MIN_BUDGET_KCAL.female).toBe(true);
  });

  it('never carries more than six hundred calories of correction', () => {
    for (const adjustKcal of [-550, 0, 550]) {
      const down = review(weeks(2400, 0.75), profile, adjustKcal);
      const up = review(weeks(1700, -1.4), profile, adjustKcal);

      expect(Math.abs(down?.adjustKcal ?? 0)).toBeLessThanOrEqual(600);
      expect(Math.abs(up?.adjustKcal ?? 0)).toBeLessThanOrEqual(600);
    }
  });

  it('does not follow someone losing too fast on days under the floor', () => {
    const outcome = review(weeks(1000, -1));

    expect(outcome?.verdict).toMatchObject({ verdict: 'under_floor', deltaKcal: 0 });
    expect(outcome?.adjustKcal).toBe(0);
  });

  it('takes nothing away from someone hungry most evenings', () => {
    expect(review(weeks(2400, 0.75, 6))?.verdict).toMatchObject({ deltaKcal: 0, verdict: 'held', hungryDays: 6 });
  });

  it('names the rate itself when the weight obeys and the person does not', () => {
    expect(review(weeks(1725, -0.25, 6))?.verdict?.verdict).toBe('strained');
  });

  it('still gives calories to someone hungry', () => {
    const verdict = review(weeks(1700, -1.4, 6))?.verdict;

    expect(verdict?.verdict).toBe('adjusted');
    expect(verdict?.deltaKcal).toBeGreaterThan(0);
  });

  it('ignores hunger with too few answers', () => {
    const window = weeks(2400, 0.75, 10);
    const days = Arr.map(window.days, (day, back) => (back < 7 ? day : { ...day, hunger: null }));

    expect(review({ ...window, days })?.verdict?.verdict).toBe('adjusted');
  });

  it('counts a skipped moment as covered, not as a gap in the logging', () => {
    const window = weeks(1000, 0.75);
    const days = Arr.map(window.days, (day) => ({
      ...day,
      meals: Arr.filter(day.meals, ({ mealType }) => mealType !== 'breakfast'),
    }));
    const fasting = Arr.map(days, (day) => ({ ...day, fasted: ['breakfast'] as const }));

    expect(review({ ...window, days })?.verdict).toBeNull();
    expect(review({ ...window, days }, { ...profile, skippedMoments: ['breakfast'] })?.verdict).not.toBeNull();
    // The window starts at noon on its first day, whose fast may have come before.
    expect(review({ ...window, days: fasting })?.verdict?.daysLogged).toBe(27);
  });

  it('gives a verdict whole enough to be kept', () => {
    const verdict = review(weeks(2400, 0.75))?.verdict;

    expect(Schema.is(Verdict)(verdict)).toBe(true);
    expect(verdict).toMatchObject({ observedKgPerWeek: 0.75, askedKgPerWeek: -0.25, daysLogged: 28, weighIns: 28 });
  });
});
