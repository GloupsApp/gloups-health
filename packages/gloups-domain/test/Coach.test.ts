import { describe, expect, it } from '@effect/vitest';

import { eatenAt } from '../src/Coach/eaten-at.ts';
import { replyOfMeals } from '../src/Coach/reply.ts';

describe('eatenAt', () => {
  /** Half past midnight in Paris, on the 22nd. */
  const now = Date.UTC(2026, 11, 21, 23, 30);
  const said = (when: { readonly daysAgo?: number; readonly time?: string }) =>
    eatenAt({ now, timeZone: 'Europe/Paris', ...when });

  it('is now when nothing is said', () => {
    expect(said({})).toBe(now);
    expect(said({ daysAgo: 0 })).toBe(now);
  });

  it('is on their clock and their calendar', () => {
    expect(said({ daysAgo: 1, time: '08:30' })).toBe(Date.UTC(2026, 11, 21, 7, 30));
    expect(said({ time: '00:10' })).toBe(Date.UTC(2026, 11, 21, 23, 10));
  });

  it('is midday for a day without a time', () => {
    expect(said({ daysAgo: 2 })).toBe(Date.UTC(2026, 11, 20, 11));
  });

  it('is never ahead', () => {
    expect(said({ time: '20:00' })).toBe(now);
  });

  it.each([
    ['the evening of a day of 23 hours', '2026-03-29T22:30:00Z', 'Europe/Paris', { daysAgo: 1 }, '2026-03-29T10:00:00Z'],
    ['the evening of a day of 25 hours', '2026-10-25T22:30:00Z', 'Europe/Paris', { daysAgo: 1 }, '2026-10-24T10:00:00Z'],
    ['the day the clocks go forward', '2026-03-29T18:00:00Z', 'Europe/Paris', { time: '12:30' }, '2026-03-29T10:30:00Z'],
    ['the day the clocks go back', '2026-10-25T18:00:00Z', 'Europe/Paris', { time: '12:30' }, '2026-10-25T11:30:00Z'],
    ['six days after a change', '2026-04-03T22:30:00Z', 'Europe/Paris', { daysAgo: 6 }, '2026-03-29T10:00:00Z'],
    ['a change that skips midnight', '2026-03-30T00:00:00Z', 'America/Nuuk', { daysAgo: 1 }, '2026-03-28T14:00:00Z'],
    ['a zone written as an offset', '2026-09-10T18:00:00Z', '+02', { time: '12:30' }, '2026-09-10T10:30:00Z'],
  ])('keeps the day and the hour on %s', (_when, at, timeZone, when, expected) => {
    expect(eatenAt({ now: Date.parse(at), timeZone, ...when })).toBe(Date.parse(expected));
  });
});

describe('replyOfMeals', () => {
  const meals = [
    { id: 'a', title: 'Soupe', totalKcal: 120, action: 'logged' },
    { id: 'b', title: 'Riz', totalKcal: 180, action: 'fixed' },
    { id: 'c', title: 'Pain', totalKcal: 90, action: 'removed' },
  ] as const;

  it('says each thing done, in the language they read', () => {
    expect(replyOfMeals({ meals, language: 'fr' })).toBe('Soupe noté, 120 kcal. Riz corrigé, 180 kcal. Pain retiré, 90 kcal.');
    expect(replyOfMeals({ meals, language: 'en' })).toBe('Soupe logged, 120 cal. Riz fixed, 180 cal. Pain removed, 90 cal.');
  });
});
