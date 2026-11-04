import { leverWeek, mondayOf, type Lever } from './lever';
import type { DayPoint } from './progress';

const day = (date: string, proteinG: number, logged = true): DayPoint => ({
  date,
  consumedKcal: 1800,
  budgetKcal: 1900,
  proteinG,
  carbG: 0,
  fatG: 0,
  fiberG: 0,
  logged,
  complete: logged,
  movedBonusKcal: 0,
});

const protein: Lever = { weekOf: '2026-09-28', title: '90 g de protéines', kind: 'protein', target: 90 };

describe('mondayOf', () => {
  it('finds the Monday of any day of the week, Sunday included', () => {
    expect(mondayOf('2026-09-28')).toBe('2026-09-28');
    expect(mondayOf('2026-10-01')).toBe('2026-09-28');
    expect(mondayOf('2026-10-04')).toBe('2026-09-28');
  });
});

describe('leverWeek', () => {
  it('reads each past day as kept or missed, and leaves the days ahead open', () => {
    const days = [day('2026-09-28', 95), day('2026-09-29', 60), day('2026-09-30', 0, false), day('2026-10-01', 92)];
    expect(leverWeek(protein, days, '2026-10-01')).toEqual(['kept', 'missed', 'missed', 'kept', 'ahead', 'ahead', 'ahead']);
  });

  it('keeps today open until it is kept', () => {
    expect(leverWeek(protein, [day('2026-09-28', 40)], '2026-09-28')[0]).toBe('ahead');
  });

  it('counts a day within its budget margin', () => {
    const budget: Lever = { ...protein, kind: 'budget', target: 0 };
    const over = { ...day('2026-09-28', 0), consumedKcal: 2000 };
    expect(leverWeek(budget, [over, day('2026-09-29', 0)], '2026-09-30').slice(0, 2)).toEqual(['missed', 'kept']);
  });
});
