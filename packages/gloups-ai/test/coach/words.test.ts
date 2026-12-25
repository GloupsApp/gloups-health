/** What the golden requests do not show: the limits of the thread, a day or a plan of another shape. */
import { describe, expect, it } from 'bun:test';
import type { PastMessage } from '@gloups/domain/Ai/CoachVoice';
import type { DayPoint } from '@gloups/domain/rules/progress';
import { Array as Arr, Effect, String as Str } from 'effect';

import { leverLine } from '../../src/coach/lever.ts';
import { overview } from '../../src/coach/overview.ts';
import { plateQuantity } from '../../src/coach/reply.ts';
import { situationText } from '../../src/coach/situation.ts';
import { threadWindow } from '../../src/coach/thread.ts';
import { monthlyWeights } from '../../src/coach/weights.ts';
import { scoped } from '../engine/engine.ts';
import { inputOf } from './coach.ts';
import { requestOf } from './request.ts';

const known = Effect.flatMap(inputOf('coach-gestures'), requestOf).pipe(Effect.map(({ situation }) => situation));

describe('the thread', () => {
  const said = (role: PastMessage['role'], content: string): PastMessage => ({ role, content, meals: [] });

  it('is told oldest first, with what each turn did', () => {
    const meal = { id: 'm', title: 'Riz', totalKcal: 300 };
    const fixed = { ...said('assistant', 'Fait'), meals: [{ ...meal, action: 'fixed' }, { ...meal, action: 'removed' }] } as const;
    expect(threadWindow([fixed, said('user', 'Salut')])).toBe(
      'Elle: Salut\n\nToi: Fait [corrigé: Riz, 300 kcal; retiré: Riz, 300 kcal]',
    );
  });

  it('loses its oldest messages past 2,500 characters, and never skips one', () => {
    // Exactly what is left after "Toi: court", its own "Elle: " counted.
    const filling = said('user', Str.repeat(2500 - 10 - 6)('x'));
    const past = [said('assistant', 'court'), filling];
    expect(threadWindow(past)).toHaveLength(2502);
    expect(threadWindow([said('assistant', 'courts'), filling, said('user', 'Salut')])).toBe('Toi: courts');
  });
});

describe('the quantity on a plate', () => {
  it.each([
    ['1 c. à c.', '1 tsp'],
    ['2 c. à s.', '2 tbsp'],
    ['1,5 tranche', '1.5 slices'],
    ['1/2 pièce', '1/2 piece'],
    ['1/2 c. à c.', '1/2 tsp'],
    ['3/2 tranche', '3/2 slices'],
    ['250 g', '250 g'],
    ['1,5 kg', '1,5 kg'],
    ['2 eggs', '2 eggs'],
    ['a handful', 'a handful'],
  ])('%s is read as %s in English, and as it is in French', (quantity, english) => {
    expect(plateQuantity({ quantity, language: 'en' })).toBe(english);
    expect(plateQuantity({ quantity, language: 'fr' })).toBe(quantity);
  });
});

describe('the weights', () => {
  it('are averaged by month, to a tenth', () => {
    const readings = [
      { at: Date.UTC(2026, 7, 1), kg: 80 },
      { at: Date.UTC(2026, 7, 20), kg: 79.5 },
      { at: Date.UTC(2026, 8, 1), kg: 79 },
    ];
    expect(monthlyWeights(readings)).toEqual(['2026-08: 79.8 kg', '2026-09: 79 kg']);
  });
});

describe('the challenge', () => {
  it('counts one day in the singular and several in the plural', () => {
    const dayOf = (date: string): DayPoint => ({
      date,
      consumedKcal: 1800,
      budgetKcal: 1850,
      proteinG: 95,
      carbG: 190,
      fatG: 60,
      fiberG: 20,
      logged: true,
      complete: true,
      movedBonusKcal: 0,
    });
    const lever = { weekOf: '2026-11-16', title: 'Protéines', kind: 'protein', target: 90 } as const;
    const kept = (...dates: string[]) => leverLine({ lever, days: Arr.map(dates, dayOf), today: '2026-11-18' });
    expect(kept('2026-11-17')).toContain('tenu 1 jour sur 2 déjà passés');
    expect(kept('2026-11-16', '2026-11-17', '2026-11-18')).toContain('tenu 3 jours sur 3 déjà passés');
  });
});

describe('the long view', () => {
  it('gives the latest date when there is one, and leaves small biases and unexplained hunger alone', () =>
    Effect.gen(function* () {
      const { progress } = yield* known;
      const lines = overview({
        ...progress,
        projection: { onDate: '2027-03-22', earliest: '2027-02-14', latest: '2027-06-01' },
        hunger: { answered: 11, hungry: 4, factor: null },
        corrections: { count: 9, bias: 0.04, spread: 0.2 },
      });
      expect(lines[0]).toEndWith('(entre le 2027-02-14 et le 2027-06-01).');
      expect(lines.at(-1)).toBe('Faim le soir: 4 soirs sur 11 renseignés.');
    }).pipe(scoped));
});

describe('the situation', () => {
  it('counts the days without a word in the week, but not today', () =>
    Effect.gen(function* () {
      const situation = yield* known;
      const averageWithout = (...missing: number[]) => {
        const month = Arr.map(situation.progress.month, (day, at) =>
          missing.includes(at) ? { ...day, consumedKcal: 0, logged: false } : day,
        );
        const lines = Str.split('\n')(situationText({ ...situation, progress: { ...situation.progress, month } }));
        return Arr.filter(lines, Str.startsWith('Moyenne'))[0] ?? '';
      };
      expect(averageWithout(29)).toEndWith("par rapport à l'objectif du jour");
      expect(averageWithout(28)).toEndWith(', 1 jour sans rien de noté');
      expect(averageWithout(27, 28)).toEndWith(', 2 jours sans rien de noté');
      expect(averageWithout(23, 24, 25, 26, 27, 28)).toBe('');
    }).pipe(scoped));
});
