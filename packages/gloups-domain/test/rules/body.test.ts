import { describe, expect, it } from '@effect/vitest';

import { adjustAt, firstWeight, pendingReview, type Review, weightAt } from '../../src/rules/body.ts';

const at = (day: number) => Date.UTC(2026, 8, day, 12);
const review = (day: number, extra: Partial<Review> = {}): Review => ({
  at: at(day),
  deltaKcal: -150,
  budgetKcal: 1800,
  observedKgPerWeek: -0.1,
  askedKgPerWeek: -0.5,
  daysLogged: 28,
  weighIns: 20,
  hungryDays: 0,
  verdict: 'adjusted',
  acknowledged: false,
  undoneAt: null,
  ...extra,
});

describe('weightAt', () => {
  const weighIns = [
    { at: at(20), kg: 76 },
    { at: at(1), kg: 80 },
    { at: at(10), kg: 78 },
  ];

  it('takes the last reading on or before the day, whatever order they come in', () => {
    expect(weightAt(weighIns, at(15))).toBe(78);
    expect(weightAt(weighIns, at(20))).toBe(76);
    expect(weightAt(weighIns, at(30))).toBe(76);
  });

  it('knows nothing before the first reading', () => {
    expect(weightAt(weighIns, at(0))).toBeNull();
    expect(weightAt([], at(5))).toBeNull();
  });

  it('says which reading was the first', () => {
    expect(firstWeight(weighIns)).toBe(80);
    expect(firstWeight([])).toBeNull();
  });
});

describe('adjustAt', () => {
  it('takes off what was added since, and puts back what was undone since', () => {
    const reviews = [review(5), review(12, { deltaKcal: -200, undoneAt: at(14) }), review(19)];

    // Today: -150 and -150 are on, the -200 was given back.
    expect(adjustAt(reviews, at(25), -300)).toBe(-300);
    expect(adjustAt(reviews, at(13), -300)).toBe(-350);
    expect(adjustAt(reviews, at(10), -300)).toBe(-150);
    expect(adjustAt(reviews, at(1), -300)).toBe(0);
  });
});

describe('pendingReview', () => {
  it('is the latest one neither read nor undone', () => {
    const reviews = [review(12), review(5), review(19, { acknowledged: true }), review(20, { undoneAt: at(21) })];

    expect(pendingReview(reviews)?.at).toBe(at(12));
    expect(pendingReview([review(19, { acknowledged: true })])).toBeNull();
  });
});
