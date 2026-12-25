import { describe, expect, it } from '@effect/vitest';
import * as Schema from 'effect/Schema';

import {
  addDays,
  atWallClock,
  dayKey,
  daysBetween,
  dayWindow,
  type DayWindow,
  IsoDate,
  localHour,
  localMinuteOfDay,
  mondayOf,
  TimeZone,
  utcDay,
} from '../../src/rules/calendar.ts';

const PARIS = 'Europe/Paris';

describe('dayWindow', () => {
  it('starts a summer day in Paris at ten in the evening the day before, UTC', () => {
    const { start, end } = dayWindow('2026-09-10', PARIS);

    expect(start).toBe(Date.parse('2026-09-09T22:00:00.000Z'));
    expect(end).toBe(Date.parse('2026-09-10T21:59:59.999Z'));
  });

  it('follows the clock back in winter', () => {
    const { start } = dayWindow('2026-01-15', PARIS);
    expect(start).toBe(Date.parse('2026-01-14T23:00:00.000Z'));
  });

  it('leaves a day whole where the clock never moves', () => {
    const { start, end } = dayWindow('2026-09-10', 'UTC');

    expect(start).toBe(Date.parse('2026-09-10T00:00:00.000Z'));
    expect(end).toBe(Date.parse('2026-09-10T23:59:59.999Z'));
  });
});

describe('dayKey', () => {
  it('puts a meal eaten after midnight in Paris on the new day', () => {
    // Half past midnight in Paris is half past ten the evening before in UTC.
    expect(dayKey(Date.parse('2026-09-10T22:30:00.000Z'), PARIS)).toBe('2026-09-11');
  });

  it('keeps an ordinary afternoon where it belongs', () => {
    expect(dayKey(Date.parse('2026-09-10T12:00:00.000Z'), PARIS)).toBe('2026-09-10');
  });
});

describe('dayWindow across clock changes', () => {
  const hours = (window: DayWindow) => (window.end + 1 - window.start) / 3_600_000;

  it('gives Paris a 23 hour day in spring and a 25 hour one in autumn', () => {
    expect(hours(dayWindow('2026-03-29', PARIS))).toBe(23);
    expect(hours(dayWindow('2026-10-25', PARIS))).toBe(25);
  });

  it.each([
    ['America/Santiago', '2026-09-06', '2026-09-05'],
    ['America/Havana', '2026-03-08', '2026-03-07'],
    [PARIS, '2026-03-29', '2026-03-28'],
    [PARIS, '2026-10-25', '2026-10-24'],
  ])('starts %s on %s at its first instant', (zone, date, before) => {
    const { start, end } = dayWindow(date, zone);

    expect(dayKey(start, zone)).toBe(date);
    expect(dayKey(start - 1, zone)).toBe(before);
    expect(dayKey(end, zone)).toBe(date);
  });

  it('starts Santiago at the jump when midnight never happens', () => {
    // At midnight the clock goes from UTC-4 straight to one in the morning, UTC-3.
    expect(dayWindow('2026-09-06', 'America/Santiago').start).toBe(Date.parse('2026-09-06T04:00:00.000Z'));
    expect(hours(dayWindow('2026-09-06', 'America/Santiago'))).toBe(23);
  });
});

describe('IsoDate', () => {
  it('takes a calendar date and refuses one that does not exist', () => {
    expect(Schema.is(IsoDate)('2026-02-28')).toBe(true);
    expect(Schema.is(IsoDate)('2028-02-29')).toBe(true);
    expect(Schema.is(IsoDate)('2026-02-29')).toBe(false);
    expect(Schema.is(IsoDate)('2026-13-45')).toBe(false);
    expect(Schema.is(IsoDate)('2026-9-1')).toBe(false);
  });
});

describe('TimeZone', () => {
  it('takes a zone the clock knows and refuses anything else', () => {
    expect(Schema.is(TimeZone)('Europe/Paris')).toBe(true);
    expect(Schema.is(TimeZone)('UTC')).toBe(true);
    expect(Schema.is(TimeZone)('Mars/Olympus')).toBe(false);
    expect(Schema.is(TimeZone)('')).toBe(false);
  });
});

describe('localHour', () => {
  it('reads the hour on the person clock, not the server one', () => {
    const at = Date.parse('2026-11-07T23:30:00.000Z');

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
    expect(localHour(Date.parse('2026-11-07T10:30:00.000Z'), timeZone)).toBe(hour);
  });

  it('counts midnight as zero', () => {
    expect(localHour(Date.parse('2026-11-07T00:00:00.000Z'), 'UTC')).toBe(0);
  });

  it('follows the clocks when they change', () => {
    expect(localHour(Date.parse('2026-03-29T00:59:59.000Z'), 'Europe/Paris')).toBe(1);
    expect(localHour(Date.parse('2026-03-29T01:00:00.000Z'), 'Europe/Paris')).toBe(3);
  });
});

describe('localMinuteOfDay', () => {
  it('counts from midnight on the person clock', () => {
    expect(localMinuteOfDay(Date.parse('2026-11-07T12:34:00.000Z'), 'Europe/Paris')).toBe(13 * 60 + 34);
  });

  it('keeps the minutes of a zone that sits between two hours', () => {
    expect(localMinuteOfDay(Date.parse('2026-11-07T12:00:00.000Z'), 'Asia/Kolkata')).toBe(17 * 60 + 30);
    expect(localMinuteOfDay(Date.parse('2026-11-07T12:00:00.000Z'), 'Asia/Kathmandu')).toBe(17 * 60 + 45);
  });
});

describe('addDays', () => {
  it('leaves the day alone when asked for none', () => {
    expect(addDays('2026-09-10', 0)).toBe('2026-09-10');
  });

  it('crosses months and leap days on the calendar', () => {
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });

  it('does not notice a clock change', () => {
    expect(addDays('2026-03-30', -1)).toBe('2026-03-29');
    expect(addDays('2026-10-26', -1)).toBe('2026-10-25');
  });
});

describe('atWallClock', () => {
  it('finds the instant a clock in that zone shows the time', () => {
    expect(atWallClock('2026-07-01', 12 * 60 + 30, PARIS)).toBe(Date.parse('2026-07-01T10:30:00.000Z'));
    expect(atWallClock('2026-01-01', 12 * 60 + 30, PARIS)).toBe(Date.parse('2026-01-01T11:30:00.000Z'));
  });

  it('holds the wall clock on a day of 23 hours and on one of 25', () => {
    expect(atWallClock('2026-03-29', 12 * 60, PARIS)).toBe(Date.parse('2026-03-29T10:00:00.000Z'));
    expect(atWallClock('2026-10-25', 12 * 60, PARIS)).toBe(Date.parse('2026-10-25T11:00:00.000Z'));
  });

  it('moves a time the clocks skip forward by the gap', () => {
    expect(atWallClock('2026-03-29', 2 * 60 + 30, PARIS)).toBe(Date.parse('2026-03-29T01:30:00.000Z'));
  });

  it('takes the first of a time the clocks repeat', () => {
    expect(atWallClock('2026-10-25', 2 * 60 + 30, PARIS)).toBe(Date.parse('2026-10-25T00:30:00.000Z'));
  });

  it('reads the first and last minutes of a day', () => {
    expect(atWallClock('2026-07-01', 0, PARIS)).toBe(Date.parse('2026-06-30T22:00:00.000Z'));
    expect(atWallClock('2026-07-01', 23 * 60 + 59, PARIS)).toBe(Date.parse('2026-07-01T21:59:00.000Z'));
  });

  it('accepts the zones the contract does, however they are written', () => {
    expect(atWallClock('2026-07-01', 12 * 60, 'GMT+0')).toBe(Date.parse('2026-07-01T12:00:00.000Z'));
    expect(atWallClock('2026-07-01', 12 * 60, '+02')).toBe(Date.parse('2026-07-01T10:00:00.000Z'));
  });
});

describe('mondayOf', () => {
  it('finds the Monday of any day of the week, Sunday included', () => {
    expect(mondayOf('2026-09-28')).toBe('2026-09-28');
    expect(mondayOf('2026-10-01')).toBe('2026-09-28');
    expect(mondayOf('2026-10-04')).toBe('2026-09-28');
  });
});

describe('daysBetween', () => {
  it('counts days on the calendar, either way', () => {
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetween('2026-10-26', '2026-10-24')).toBe(-2);
  });
});

describe('utcDay', () => {
  it('cuts the day at midnight in UTC', () => {
    expect(utcDay(Date.parse('2026-09-10T23:59:59.999Z'))).toBe('2026-09-10');
    expect(utcDay(Date.parse('2026-09-11T00:00:00.000Z'))).toBe('2026-09-11');
  });
});
