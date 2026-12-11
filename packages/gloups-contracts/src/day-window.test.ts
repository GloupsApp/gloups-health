import * as DateTime from 'effect/DateTime';
import { safeParse } from './schema';
import { dayKey, dayWindow, isoDateSchema, timeZoneSchema } from './day-window';

/** An instant from its ISO string, as the meals and the server hold it. */
const at = (iso: string): Date => DateTime.toDateUtc(DateTime.makeUnsafe(iso));

const PARIS = 'Europe/Paris';

describe('dayWindow', () => {
  it('starts a summer day in Paris at ten in the evening the day before, UTC', () => {
    const { start, end } = dayWindow('2026-09-10', PARIS);

    expect(start.toISOString()).toBe('2026-09-09T22:00:00.000Z');
    expect(end.toISOString()).toBe('2026-09-10T21:59:59.999Z');
  });

  it('follows the clock back in winter', () => {
    const { start } = dayWindow('2026-01-15', PARIS);
    expect(start.toISOString()).toBe('2026-01-14T23:00:00.000Z');
  });

  it('leaves a day whole where the clock never moves', () => {
    const { start, end } = dayWindow('2026-09-10', 'UTC');

    expect(start.toISOString()).toBe('2026-09-10T00:00:00.000Z');
    expect(end.toISOString()).toBe('2026-09-10T23:59:59.999Z');
  });
});

describe('dayKey', () => {
  it('puts a meal eaten after midnight in Paris on the new day', () => {
    // Half past midnight in Paris is half past ten the evening before in UTC.
    expect(dayKey(at('2026-09-10T22:30:00.000Z'), PARIS)).toBe('2026-09-11');
  });

  it('keeps an ordinary afternoon where it belongs', () => {
    expect(dayKey(at('2026-09-10T12:00:00.000Z'), PARIS)).toBe('2026-09-10');
  });
});

describe('dayWindow across clock changes', () => {
  const hours = (window: { start: Date; end: Date }) => (window.end.getTime() + 1 - window.start.getTime()) / 3_600_000;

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
    expect(dayKey(DateTime.makeUnsafe(start.getTime() - 1).pipe(DateTime.toDateUtc), zone)).toBe(before);
    expect(dayKey(end, zone)).toBe(date);
  });

  it('starts Santiago at the jump when midnight never happens', () => {
    // At midnight the clock goes from UTC-4 straight to one in the morning, UTC-3.
    expect(dayWindow('2026-09-06', 'America/Santiago').start.toISOString()).toBe('2026-09-06T04:00:00.000Z');
    expect(hours(dayWindow('2026-09-06', 'America/Santiago'))).toBe(23);
  });
});

describe('isoDateSchema', () => {
  it('takes a calendar date and refuses one that does not exist', () => {
    expect(safeParse(isoDateSchema, '2026-02-28').success).toBe(true);
    expect(safeParse(isoDateSchema, '2028-02-29').success).toBe(true);
    expect(safeParse(isoDateSchema, '2026-02-29').success).toBe(false);
    expect(safeParse(isoDateSchema, '2026-13-45').success).toBe(false);
    expect(safeParse(isoDateSchema, '2026-9-1').success).toBe(false);
  });
});

describe('timeZoneSchema', () => {
  it('takes a zone the clock knows and refuses anything else', () => {
    expect(safeParse(timeZoneSchema, 'Europe/Paris').success).toBe(true);
    expect(safeParse(timeZoneSchema, 'UTC').success).toBe(true);
    expect(safeParse(timeZoneSchema, 'Mars/Olympus').success).toBe(false);
    expect(safeParse(timeZoneSchema, '').success).toBe(false);
  });
});
