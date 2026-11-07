import { describe, expect, it } from 'bun:test';
import { atWallClock, daysBefore } from './wall-clock';

const PARIS = 'Europe/Paris';

describe('daysBefore', () => {
  it('leaves the day alone when asked for none', () => {
    expect(daysBefore('2026-09-10', 0)).toBe('2026-09-10');
  });

  it('crosses months and leap days on the calendar', () => {
    expect(daysBefore('2026-03-01', 1)).toBe('2026-02-28');
    expect(daysBefore('2024-03-01', 1)).toBe('2024-02-29');
    expect(daysBefore('2027-01-01', 1)).toBe('2026-12-31');
  });

  it('does not notice a clock change', () => {
    expect(daysBefore('2026-03-30', 1)).toBe('2026-03-29');
    expect(daysBefore('2026-10-26', 1)).toBe('2026-10-25');
  });
});

describe('atWallClock', () => {
  it('finds the instant a clock in that zone shows the time', () => {
    expect(atWallClock('2026-07-01', 12 * 60 + 30, PARIS).toISOString()).toBe('2026-07-01T10:30:00.000Z');
    expect(atWallClock('2026-01-01', 12 * 60 + 30, PARIS).toISOString()).toBe('2026-01-01T11:30:00.000Z');
  });

  it('holds the wall clock on a day of 23 hours and on one of 25', () => {
    expect(atWallClock('2026-03-29', 12 * 60, PARIS).toISOString()).toBe('2026-03-29T10:00:00.000Z');
    expect(atWallClock('2026-10-25', 12 * 60, PARIS).toISOString()).toBe('2026-10-25T11:00:00.000Z');
  });

  it('moves a time the clocks skip forward by the gap', () => {
    expect(atWallClock('2026-03-29', 2 * 60 + 30, PARIS).toISOString()).toBe('2026-03-29T01:30:00.000Z');
  });

  it('takes the first of a time the clocks repeat', () => {
    expect(atWallClock('2026-10-25', 2 * 60 + 30, PARIS).toISOString()).toBe('2026-10-25T00:30:00.000Z');
  });

  it('reads the first and last minutes of a day', () => {
    expect(atWallClock('2026-07-01', 0, PARIS).toISOString()).toBe('2026-06-30T22:00:00.000Z');
    expect(atWallClock('2026-07-01', 23 * 60 + 59, PARIS).toISOString()).toBe('2026-07-01T21:59:00.000Z');
  });

  it('accepts the zones the contract does, however they are written', () => {
    expect(atWallClock('2026-07-01', 12 * 60, 'GMT+0').toISOString()).toBe('2026-07-01T12:00:00.000Z');
    expect(atWallClock('2026-07-01', 12 * 60, '+02').toISOString()).toBe('2026-07-01T10:00:00.000Z');
  });
});
