import { describe, expect, it } from 'bun:test';
import { localHour, localMinuteOfDay } from './local-hour';
import { dateAt } from './wall-clock';

describe('localHour', () => {
  it('reads the hour on the person clock, not the server one', () => {
    const at = dateAt('2026-11-07T23:30:00.000Z');

    expect(localHour(at, 'UTC')).toBe(23);
    expect(localHour(at, 'Europe/Paris')).toBe(0);
    expect(localHour(at, 'America/New_York')).toBe(18);
  });

  it.each([
    ['GMT+0', 10],
    ['GMT-0', 10],
    ['+02', 12],
    ['+02:00', 12],
    ['-05:00', 5],
    ['+0530', 16],
    ['Etc/GMT+1', 9],
  ])('reads a zone written as %s, which the contract accepts', (timeZone, hour) => {
    expect(localHour(dateAt('2026-11-07T10:30:00.000Z'), timeZone)).toBe(hour);
  });

  it('counts midnight as zero', () => {
    expect(localHour(dateAt('2026-11-07T00:00:00.000Z'), 'UTC')).toBe(0);
  });

  it('follows the clocks when they change', () => {
    expect(localHour(dateAt('2026-03-29T00:59:59.000Z'), 'Europe/Paris')).toBe(1);
    expect(localHour(dateAt('2026-03-29T01:00:00.000Z'), 'Europe/Paris')).toBe(3);
  });
});

describe('localMinuteOfDay', () => {
  it('counts from midnight on the person clock', () => {
    expect(localMinuteOfDay(dateAt('2026-11-07T12:34:00.000Z'), 'Europe/Paris')).toBe(13 * 60 + 34);
  });

  it('keeps the minutes of a zone that sits between two hours', () => {
    expect(localMinuteOfDay(dateAt('2026-11-07T12:00:00.000Z'), 'Asia/Kolkata')).toBe(17 * 60 + 30);
    expect(localMinuteOfDay(dateAt('2026-11-07T12:00:00.000Z'), 'Asia/Kathmandu')).toBe(17 * 60 + 45);
  });
});
