import { describe, expect, it } from 'bun:test';
import { DateTime, String as Str } from 'effect';
import { averageBy, eatenAt, plateQuantity, replyOf, threadWindow, type CoachMeal } from './coach';

/** A JavaScript date at an instant written in ISO 8601 or as epoch milliseconds. */
const at = (input: string | number): Date => DateTime.toDate(DateTime.makeUnsafe(input));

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
      { role: 'user', content: Str.repeat('x', 3000), meals: [] },
    ];

    expect(threadWindow(past)).toBe('Toi: récent');
  });
});

describe('replyOf', () => {
  it('keeps an answer', () => {
    expect(replyOf('Voilà', [meal], 'fr')).toBe('Voilà');
    expect(replyOf('Here', [meal], 'en')).toBe('Here');
  });

  it('says what was done when the rounds ran out', () => {
    expect(replyOf('', [meal], 'fr')).toBe('Riz noté, 300 kcal.');
    expect(replyOf('', [meal], 'en')).toBe('Riz logged, 300 cal.');
  });

  it('introduces a plate card that came with no words', () => {
    expect(replyOf('', [], 'fr', true)).toBe('Voici une idée, avec les quantités juste en dessous.');
    expect(replyOf('', [], 'en', true)).toBe("Here's an idea, with the amounts just below.");
  });

  it('owns up when nothing was done', () => {
    expect(replyOf('', [], 'fr')).toBe("Je n'ai pas réussi à aller au bout, reformule ?");
    expect(replyOf('', [], 'en')).toBe("I couldn't get to the end of that. Could you rephrase?");
  });
});

describe('plateQuantity', () => {
  it('reads unit codes in English', () => {
    expect(plateQuantity('1 c. à c.', 'en')).toBe('1 tsp');
    expect(plateQuantity('2 c. à s.', 'en')).toBe('2 tbsp');
    expect(plateQuantity('1,5 tranche', 'en')).toBe('1.5 slices');
  });

  it('leaves weights, free text and French alone', () => {
    expect(plateQuantity('250 g', 'en')).toBe('250 g');
    expect(plateQuantity('2 eggs', 'en')).toBe('2 eggs');
    expect(plateQuantity('1 c. à c.', 'fr')).toBe('1 c. à c.');
  });
});

describe('eatenAt', () => {
  const now = at(Date.UTC(2026, 8, 10, 18));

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

  describe('around a clock change', () => {
    const PARIS = 'Europe/Paris';

    it('keeps yesterday when today lasted 23 hours', () => {
      const justAfter = at('2026-03-29T22:30:00.000Z');

      expect(eatenAt(justAfter, PARIS, 1, undefined).toISOString()).toBe('2026-03-29T10:00:00.000Z');
    });

    it('keeps yesterday when today lasted 25 hours', () => {
      const lateOnTheDay = at('2026-10-25T22:30:00.000Z');

      expect(eatenAt(lateOnTheDay, PARIS, 1, undefined).toISOString()).toBe('2026-10-24T10:00:00.000Z');
    });

    it('reads the time on her own clock on the day the clocks go forward', () => {
      const evening = at('2026-03-29T18:00:00.000Z');

      expect(eatenAt(evening, PARIS, 0, '12:30').toISOString()).toBe('2026-03-29T10:30:00.000Z');
    });

    it('reads the time on her own clock on the day the clocks go back', () => {
      const evening = at('2026-10-25T18:00:00.000Z');

      expect(eatenAt(evening, PARIS, 0, '12:30').toISOString()).toBe('2026-10-25T11:30:00.000Z');
    });

    it('counts back across a clock change without losing a day', () => {
      const aWeekLater = at('2026-04-03T22:30:00.000Z');

      expect(eatenAt(aWeekLater, PARIS, 6, undefined).toISOString()).toBe('2026-03-29T10:00:00.000Z');
    });

    it('counts back through a clock change that lands on midnight', () => {
      const afterTheGap = at('2026-03-30T00:00:00.000Z');

      expect(eatenAt(afterTheGap, 'America/Nuuk', 1, undefined).toISOString()).toBe('2026-03-28T14:00:00.000Z');
    });

    it('reads a zone written as an offset', () => {
      expect(eatenAt(now, 'GMT+0', 0, '12:30').toISOString()).toBe('2026-09-10T12:30:00.000Z');
      expect(eatenAt(now, '+02', 0, '12:30').toISOString()).toBe('2026-09-10T10:30:00.000Z');
    });
  });
});

describe('averageBy', () => {
  it('gives one average per period, rounded to a tenth', () => {
    const entries = [
      { measuredAt: at('2026-08-01'), kg: 80 },
      { measuredAt: at('2026-08-20'), kg: 79.5 },
      { measuredAt: at('2026-09-01'), kg: 79 },
    ];

    expect(averageBy(entries, (date) => Str.slice(date.toISOString(), 0, 7))).toEqual([
      '2026-08: 79.8 kg',
      '2026-09: 79 kg',
    ]);
  });
});
