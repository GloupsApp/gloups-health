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
