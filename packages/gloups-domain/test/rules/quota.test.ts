import { describe, expect, it } from '@effect/vitest';

import {
  type AllowanceFacts,
  analysesResetAt,
  analysesState,
  questionsResetAt,
  questionsState,
  quotaWeek,
} from '../../src/rules/quota.ts';

const utc = (day: number, hour = 0) => Date.UTC(2026, 8, day, hour);
const wednesday = utc(9, 15);
const free: AllowanceFacts = {
  plan: { paid: false, paidUntil: null },
  analyses: { on: '2026-09-09', ids: ['a', 'b'] },
  questions: { week: '2026-09-07', ids: ['q'] },
};
const paidUntil = (end: number | null): AllowanceFacts => ({ ...free, plan: { paid: true, paidUntil: end } });

describe('analysesState', () => {
  it('counts today', () => {
    expect(analysesState(free, wednesday)).toEqual({ used: 2, limit: 3, remaining: 1 });
  });

  it('starts again on a new day', () => {
    expect(analysesState(free, utc(10, 1)).used).toBe(0);
  });

  it('never answers a negative remainder', () => {
    const over = { ...free, analyses: { on: '2026-09-09', ids: ['a', 'b', 'c', 'd', 'e'] } };
    expect(analysesState(over, wednesday).remaining).toBe(0);
  });

  it('does not count someone who pays', () => {
    expect(analysesState(paidUntil(null), wednesday)).toEqual({ used: 0, limit: null, remaining: null });
  });

  it('counts someone again once the paid period has ended', () => {
    expect(analysesState(paidUntil(utc(9, 14)), wednesday)).toEqual({ used: 2, limit: 3, remaining: 1 });
    expect(analysesState(paidUntil(utc(9, 16)), wednesday).limit).toBeNull();
  });
});

describe('questionsState', () => {
  it('counts this week, Monday to Sunday', () => {
    expect(questionsState(free, utc(13, 23))).toEqual({ used: 1, limit: 10, remaining: 9 });
  });

  it('counts again once the paid period has ended', () => {
    expect(questionsState(paidUntil(utc(9)), wednesday)).toEqual({ used: 1, limit: 10, remaining: 9 });
  });

  it('starts again on Monday', () => {
    expect(questionsState(free, utc(14)).used).toBe(0);
  });
});

describe('when quotas turn over', () => {
  it('finds the Monday of a Sunday', () => {
    expect(quotaWeek(utc(13, 23))).toBe('2026-09-07');
  });

  it('gives analyses back at midnight UTC, and questions on the next Monday', () => {
    expect(analysesResetAt(wednesday)).toBe(utc(10));
    expect(questionsResetAt(wednesday)).toBe(utc(14));
    expect(questionsResetAt(utc(14))).toBe(utc(21));
  });
});
