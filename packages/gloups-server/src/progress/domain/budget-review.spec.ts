import { describe, expect, it } from 'bun:test';
import { MIN_BUDGET_KCAL } from '@gloups/contracts';
import { Array as Arr } from 'effect';
import { dateAt } from '../../shared/domain/wall-clock';
import {
  reviewBudget,
  reviewSchedule,
  type ReviewAccount,
  type ReviewProfile,
  type ReviewWindow,
} from './budget-review';

const DAY = 86_400_000;
const now = dateAt(Date.UTC(2026, 8, 30, 12));
const account: ReviewAccount = {
  createdAt: dateAt(now.getTime() - 120 * DAY),
  reviewAfter: dateAt(now.getTime() - DAY),
  budgetAdjustKcal: 0,
};
const profile: ReviewProfile = {
  sex: 'female',
  weightKg: 75,
  heightCm: 168,
  birthYear: 1990,
  activityLevel: 'light',
  goal: 'lose',
  rateKgPerWeek: 0.25,
  timeZone: 'Europe/Paris',
  skippedMoments: [],
};

/** Twenty-eight full days at this intake, with a scale moving at this pace. */
function weeks(kcalPerDay: number, kgPerWeek: number, hungry = 0): ReviewWindow {
  const days = Array.from({ length: 28 }, (_, index) => dateAt(now.getTime() - (index + 1) * DAY));
  return {
    weights: Arr.map([...days].reverse(), (measuredAt, index) => ({ measuredAt, kg: 75 + (kgPerWeek * index) / 7 })),
    meals: Arr.flatMap(days, (eatenAt) =>
      Arr.map(['breakfast', 'lunch', 'dinner'] as const, (mealType) => ({
        eatenAt,
        mealType,
        totalKcal: kcalPerDay / 3,
      })),
    ),
    evenings: Array.from({ length: 10 }, (_, index) => ({ level: index < hungry ? 1 : 0 })),
    fasts: [],
    activity: [],
  };
}

const review = (window: ReviewWindow, who: ReviewProfile = profile, adjust = 0) =>
  reviewBudget({ ...account, budgetAdjustKcal: adjust }, who, window, 28, now);

describe('reviewSchedule', () => {
  it('waits a full window past the settling week before the first review', () => {
    const fresh = { createdAt: now, reviewAfter: null, budgetAdjustKcal: 0 };

    expect(reviewSchedule(fresh, now).due.getTime()).toBe(now.getTime() + 35 * DAY);
  });

  it('never reads the settling week', () => {
    const young = { ...account, createdAt: dateAt(now.getTime() - 20 * DAY) };

    expect(reviewSchedule(young, now).windowDays).toBe(13);
  });
});

describe('reviewBudget', () => {
  it('says nothing and looks again tomorrow when too few days are logged', () => {
    const thin = { ...weeks(1725, -0.25), meals: [] };
    const outcome = review(thin);

    expect(outcome.verdict).toBeUndefined();
    expect(outcome.reviewAfter.getTime()).toBe(now.getTime() + DAY);
  });

  it('says nothing and looks again tomorrow when too few weigh-ins exist', () => {
    const window = weeks(1725, -0.25);
    const outcome = review({ ...window, weights: window.weights.slice(0, 9) });

    expect(outcome.verdict).toBeUndefined();
    expect(outcome.reviewAfter.getTime()).toBe(now.getTime() + DAY);
  });

  it('never moves the budget by more than two hundred calories at a time', () => {
    const outcome = review(weeks(2400, 0.75));

    expect(outcome.verdict?.verdict).toBe('adjusted');
    expect(Math.abs(outcome.verdict?.deltaKcal ?? 0)).toBeLessThanOrEqual(200);
  });

  it('asks for less when the scale refuses to fall', () => {
    expect(review(weeks(2400, 0.75)).verdict?.deltaKcal).toBeLessThan(0);
  });

  it('gives more when the weight falls far faster than asked', () => {
    expect(review(weeks(1700, -1.4)).verdict?.deltaKcal).toBeGreaterThan(0);
  });

  it('leaves the budget alone when the weight obeys', () => {
    const steady = review(weeks(1725, -0.25));

    expect(steady.budgetAdjustKcal).toBeUndefined();
    expect(steady.verdict === undefined || steady.verdict.deltaKcal === 0).toBe(true);
    expect(steady.reviewAfter.getTime()).toBe(now.getTime() + 14 * DAY);
  });

  it('never cuts past a quarter of what the person spends', () => {
    const steep = { ...profile, rateKgPerWeek: 0.5 };

    expect(review(weeks(1800, 0.5), steep).verdict).toBeUndefined();
  });

  it('never prescribes under the floor', () => {
    const budget = review(weeks(2400, 0.75), profile, -550).verdict?.budgetKcal;

    expect(budget === undefined || budget >= MIN_BUDGET_KCAL.female).toBe(true);
  });

  it('never carries more than six hundred calories of correction', () => {
    const outcome = review(weeks(2400, 0.75), profile, -550);

    expect(Math.abs(outcome.budgetAdjustKcal ?? 0)).toBeLessThanOrEqual(600);
  });

  it('does not follow someone losing too fast on days under the floor', () => {
    const outcome = review(weeks(1000, -1));

    expect(outcome.verdict).toMatchObject({ verdict: 'under_floor', deltaKcal: 0 });
    expect(outcome.budgetAdjustKcal).toBeUndefined();
  });

  it('takes nothing away from someone hungry most evenings', () => {
    const verdict = review(weeks(2400, 0.75, 6)).verdict;

    expect(verdict?.deltaKcal).toBe(0);
    expect(verdict?.verdict).toBe('held');
    expect(verdict?.hungryDays).toBe(6);
  });

  it('names the rate itself when the weight obeys and the person does not', () => {
    expect(review(weeks(1725, -0.25, 6)).verdict?.verdict).toBe('strained');
  });

  it('still gives calories to someone hungry', () => {
    const outcome = review(weeks(1700, -1.4, 6));

    expect(outcome.verdict?.verdict).toBe('adjusted');
    expect(outcome.verdict?.deltaKcal).toBeGreaterThan(0);
  });

  it('ignores hunger with too few answers', () => {
    const window = { ...weeks(2400, 0.75), evenings: Array.from({ length: 7 }, () => ({ level: 1 })) };

    expect(review(window).verdict?.verdict).toBe('adjusted');
  });

  it('counts a skipped moment as covered, not as a gap in the logging', () => {
    const window = weeks(2400, 0.75);
    const noBreakfast = { ...window, meals: Arr.filter(window.meals, ({ mealType }) => mealType !== 'breakfast') };

    expect(review(noBreakfast, { ...profile, skippedMoments: ['breakfast'] }).verdict).toBeDefined();
  });
});
