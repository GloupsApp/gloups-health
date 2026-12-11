import { describe, expect, it } from 'bun:test';
import { DateTime } from 'effect';
import { dailyState, startOfNextWeek, startOfWeek, weeklyState, type QuotaAccount } from './quota';

/** A JavaScript date at the given UTC instant. */
const utc = (...parts: [number, number, number, number?]): Date =>
  DateTime.toDate(DateTime.makeUnsafe(Date.UTC(...parts)));

const wednesday = utc(2026, 8, 9, 15);
const free: QuotaAccount = {
  tier: 'free',
  quotaDate: utc(2026, 8, 9),
  quotaUsed: 2,
  coachWeek: utc(2026, 8, 7),
  coachUsed: 1,
  paidUntil: null,
};

describe('dailyState', () => {
  it('counts today', () => {
    expect(dailyState(free, wednesday, 5)).toEqual({ used: 2, limit: 5, remaining: 3 });
  });

  it('starts again on a new day', () => {
    expect(dailyState(free, utc(2026, 8, 10, 1), 5).used).toBe(0);
  });

  it('never answers a negative remainder', () => {
    expect(dailyState({ ...free, quotaUsed: 9 }, wednesday, 5).remaining).toBe(0);
  });

  it('does not count someone who pays', () => {
    expect(dailyState({ ...free, tier: 'paid' }, wednesday, 5)).toEqual({ used: 0, limit: null, remaining: null });
  });

  it('counts someone again once the paid period has ended', () => {
    const ended = { ...free, tier: 'paid', paidUntil: utc(2026, 8, 9, 14) };
    expect(dailyState(ended, wednesday, 5)).toEqual({ used: 2, limit: 5, remaining: 3 });
    expect(dailyState({ ...ended, paidUntil: utc(2026, 8, 9, 16) }, wednesday, 5).limit).toBeNull();
  });
});

describe('weeklyState', () => {
  it('counts this week, Monday to Sunday', () => {
    expect(weeklyState(free, utc(2026, 8, 13, 23), 3).used).toBe(1);
  });

  it('counts the coach again once the paid period has ended', () => {
    const ended = { ...free, tier: 'paid', paidUntil: utc(2026, 8, 9) };
    expect(weeklyState(ended, wednesday, 3)).toEqual({ used: 1, limit: 3, remaining: 2 });
  });

  it('starts again on Monday', () => {
    expect(weeklyState(free, utc(2026, 8, 14), 3).used).toBe(0);
  });
});

describe('startOfWeek', () => {
  it('finds the Monday of a Sunday', () => {
    expect(startOfWeek(utc(2026, 8, 13, 23)).toISOString()).toBe('2026-09-07T00:00:00.000Z');
  });

  it('resets on the next Monday', () => {
    expect(startOfNextWeek(wednesday).toISOString()).toBe('2026-09-14T00:00:00.000Z');
  });
});
