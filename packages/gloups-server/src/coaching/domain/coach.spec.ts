import { describe, expect, it } from 'bun:test';
import { averageBy, eatenAt, replyOf, threadWindow, type CoachMeal } from './coach';

const meal: CoachMeal = { id: 'm', title: 'Riz', totalKcal: 300, action: 'logged' };

describe('threadWindow', () => {
  it('reads oldest first, from turns given newest first', () => {
    const past = [
      { role: 'assistant', content: 'Bien', meals: [] },
      { role: 'user', content: 'Salut', meals: [] },
    ];

    expect(threadWindow(past)).toBe('Elle: Salut\n\nToi: Bien');
  });

  it('keeps what a turn did to the journal with its words', () => {
    expect(threadWindow([{ role: 'assistant', content: 'Fait', meals: [meal] }])).toBe(
      'Toi: Fait [noté: Riz, 300 kcal]',
    );
  });

  it('lets the oldest turns fall off rather than the newest', () => {
    const past = [
      { role: 'assistant', content: 'récent', meals: [] },
      { role: 'user', content: 'x'.repeat(3000), meals: [] },
    ];

    expect(threadWindow(past)).toBe('Toi: récent');
  });
});

describe('replyOf', () => {
  it('keeps an answer', () => {
    expect(replyOf('Voilà', [meal])).toBe('Voilà');
  });

  it('says what was done when the rounds ran out', () => {
    expect(replyOf('', [meal])).toBe('Riz noté, 300 kcal.');
  });

  it('owns up when nothing was done', () => {
    expect(replyOf('', [])).toBe("Je n'ai pas réussi à aller au bout, reformule ?");
  });
});

describe('eatenAt', () => {
  const now = new Date(Date.UTC(2026, 8, 10, 18));

  it('is now when nothing was said', () => {
    expect(eatenAt(now, 'Europe/Paris', 0, undefined)).toEqual(now);
  });

  it('reads a time on her own clock', () => {
    expect(eatenAt(now, 'Europe/Paris', 0, '12:30').toISOString()).toBe('2026-09-10T10:30:00.000Z');
  });

  it('goes back a day, at noon when no time was said', () => {
    expect(eatenAt(now, 'Europe/Paris', 1, undefined).toISOString()).toBe('2026-09-09T10:00:00.000Z');
  });

  it('never lands in the future', () => {
    expect(eatenAt(now, 'Europe/Paris', 0, '23:00')).toEqual(now);
  });
});

describe('averageBy', () => {
  it('gives one average per period, rounded to a tenth', () => {
    const entries = [
      { measuredAt: new Date('2026-08-01'), kg: 80 },
      { measuredAt: new Date('2026-08-20'), kg: 79.5 },
      { measuredAt: new Date('2026-09-01'), kg: 79 },
    ];

    expect(averageBy(entries, (date) => date.toISOString().slice(0, 7))).toEqual([
      '2026-08: 79.8 kg',
      '2026-09: 79 kg',
    ]);
  });
});
