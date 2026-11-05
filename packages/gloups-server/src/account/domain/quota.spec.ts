import { describe, expect, it } from 'bun:test';
import { dailyState, startOfNextWeek, startOfWeek, weeklyState, type QuotaAccount } from './quota';

const wednesday = new Date(Date.UTC(2026, 8, 9, 15));
const free: QuotaAccount = {
  tier: 'free',
  quotaDate: new Date(Date.UTC(2026, 8, 9)),
  quotaUsed: 2,
  coachWeek: new Date(Date.UTC(2026, 8, 7)),
  coachUsed: 1,
};

describe('dailyState', () => {
  it('counts today', () => {
    expect(dailyState(free, wednesday, 5)).toEqual({ used: 2, limit: 5, remaining: 3 });
  });

  it('starts again on a new day', () => {
    expect(dailyState(free, new Date(Date.UTC(2026, 8, 10, 1)), 5).used).toBe(0);
  });

  it('never answers a negative remainder', () => {
    expect(dailyState({ ...free, quotaUsed: 9 }, wednesday, 5).remaining).toBe(0);
  });

  it('does not count someone who pays', () => {
    expect(dailyState({ ...free, tier: 'paid' }, wednesday, 5)).toEqual({ used: 0, limit: null, remaining: null });
  });
});

describe('weeklyState', () => {
  it('counts this week, Monday to Sunday', () => {
    expect(weeklyState(free, new Date(Date.UTC(2026, 8, 13, 23)), 3).used).toBe(1);
  });

  it('starts again on Monday', () => {
    expect(weeklyState(free, new Date(Date.UTC(2026, 8, 14)), 3).used).toBe(0);
  });
});

describe('startOfWeek', () => {
  it('finds the Monday of a Sunday', () => {
    expect(startOfWeek(new Date(Date.UTC(2026, 8, 13, 23))).toISOString()).toBe('2026-09-07T00:00:00.000Z');
  });

  it('resets on the next Monday', () => {
    expect(startOfNextWeek(wednesday).toISOString()).toBe('2026-09-14T00:00:00.000Z');
  });
});
