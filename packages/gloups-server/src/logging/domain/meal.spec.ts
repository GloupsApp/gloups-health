import { describe, expect, it } from 'bun:test';
import { Array as Arr, DateTime } from 'effect';
import {
  clockAgrees,
  dayStartOf,
  declaredTotals,
  frequentMeals,
  mealTypeAt,
  readAlternatives,
  rescaledLine,
  resizedLine,
  servedLine,
  swappedAlternatives,
  toEstimation,
  totalsFor,
  usualPlace,
} from './meal';

const date = (input: string | number) => DateTime.toDateUtc(DateTime.makeUnsafe(input));

const line = {
  confidence: 1,
  quantity: 200,
  unit: 'g',
  grams: 200,
  kcal: 300,
  proteinG: 10,
  carbG: 40,
  fatG: 8,
  fiberG: 4,
  alcoholG: 0,
};

describe('frequentMeals', () => {
  const meal = (id: string, title: string) => ({ id, title, totalKcal: 100 });

  it('counts titles alike whatever their spelling, keeping the newest id', () => {
    expect(frequentMeals([meal('new', 'Pâtes, sauce!'), meal('old', 'pâtes sauce')], 4)).toEqual([
      { id: 'new', title: 'Pâtes, sauce!', totalKcal: 100, times: 2 },
    ]);
  });

  it('leaves out what was eaten only once, and keeps the commonest first', () => {
    const recent = [meal('a', 'Soupe'), meal('b', 'Riz'), meal('c', 'Riz'), meal('d', 'Riz'), meal('e', 'Soupe'), meal('f', 'Pomme')];

    expect(Arr.map(frequentMeals(recent, 4), ({ title }) => title)).toEqual(['Riz', 'Soupe']);
  });
});

describe('totalsFor', () => {
  it('keeps the width of the range when the total moves', () => {
    const totals = totalsFor({ totalKcal: 600, kcalLow: 500, kcalHigh: 700 }, [line]);

    expect(totals).toMatchObject({ totalKcal: 300, kcalLow: 250, kcalHigh: 350 });
  });

  it('copes with a meal that started at zero', () => {
    const totals = totalsFor({ totalKcal: 0, kcalLow: 0, kcalHigh: 0 }, [line]);

    expect(totals).toMatchObject({ totalKcal: 300, kcalLow: 0, kcalHigh: 0 });
  });
});

describe('declaredTotals', () => {
  it('carries no range', () => {
    expect(declaredTotals([line as never, line as never])).toMatchObject({
      totalKcal: 600,
      kcalLow: 600,
      kcalHigh: 600,
      proteinG: 20,
    });
  });
});

describe('resizedLine', () => {
  it('scales everything when more of the same was eaten', () => {
    const { factor, scaled } = resizedLine(line, 300, undefined);

    expect(factor).toBe(1.5);
    expect(scaled).toMatchObject({ quantity: 300, unit: 'g', grams: 300, kcal: 450, proteinG: 15 });
  });

  it('keeps the values when the same portion is said in other words', () => {
    const { factor, scaled } = resizedLine(line, 3, 'carrés');

    expect(factor).toBe(1);
    expect(scaled).toMatchObject({ quantity: 3, unit: 'carrés', grams: 200, kcal: 300 });
  });

  it('scales when the unit is named but unchanged', () => {
    expect(resizedLine(line, 100, 'g').factor).toBe(0.5);
  });
});

describe('rescaledLine', () => {
  it('moves the figures and leaves the portion as named', () => {
    expect(rescaledLine(line, 0.5)).toMatchObject({ quantity: 200, grams: 200, kcal: 150, proteinG: 5 });
  });
});

describe('servedLine', () => {
  it('moves the portion with the figures', () => {
    expect(servedLine(line, 0.5)).toMatchObject({ quantity: 100, grams: 100, kcal: 150 });
  });

  it('keeps an unweighed line unweighed', () => {
    expect(servedLine({ ...line, grams: null }, 0.5).grams).toBeNull();
  });
});

describe('swappedAlternatives', () => {
  const alternative = (name: string) => ({ name, kcal: 1, proteinG: 1, carbG: 1, fatG: 1, fiberG: 1, alcoholG: 0 });

  it('makes the line replaced the way back', () => {
    const next = swappedAlternatives({ ...line, name: 'Bière' }, [alternative('Cidre'), alternative('Vin')], 'Vin');

    expect(Arr.map(next, ({ name }) => name)).toEqual(['Cidre', 'Bière']);
  });
});

describe('readAlternatives', () => {
  it('treats an older shape as none', () => {
    expect(readAlternatives([{ old: true }])).toEqual([]);
    expect(readAlternatives(null)).toEqual([]);
  });
});

describe('toEstimation', () => {
  it('puts the lines back in order, with no gram count as zero', () => {
    const item = { ...line, hidden: false, alternatives: null };
    const estimation = toEstimation({
      title: 'Déjeuner',
      mealType: 'lunch',
      items: [
        { ...item, name: 'Second', position: 1, grams: null },
        { ...item, name: 'Premier', position: 0 },
      ],
    });

    expect(estimation.mealType).toBe('lunch');
    expect(Arr.map(estimation.items, ({ name }) => name)).toEqual(['Premier', 'Second']);
    expect(estimation.items[1]?.grams).toBe(0);
  });
});

describe('placement', () => {
  const PARIS = 'Europe/Paris';
  const at = (hour: number, minute = 0) => date(Date.UTC(2026, 8, 10, hour - 2, minute));

  it('trusts the clock when it agrees with the moment', () => {
    expect(clockAgrees('dinner', at(20, 30), PARIS)).toBe(true);
    expect(clockAgrees('breakfast', at(12), PARIS)).toBe(false);
  });

  it('moves a breakfast noted at noon to a sensible hour', () => {
    expect(usualPlace('breakfast', at(12), [], PARIS)).toEqual(at(8, 30));
  });

  it('prefers the hour this person keeps, given three meals to learn from', () => {
    const before = [at(7), at(7, 15), at(7, 30)];

    expect(usualPlace('breakfast', at(12), before, PARIS)).toEqual(at(7, 15));
  });

  it('never moves a meal into the future', () => {
    expect(usualPlace('dinner', at(10), [], PARIS)).toEqual(at(10));
  });
});

describe('placement around a clock change', () => {
  const PARIS = 'Europe/Paris';

  it('keeps breakfast at 8:30 on the day the clocks go forward', () => {
    const noon = date('2026-03-29T10:00:00.000Z');

    expect(usualPlace('breakfast', noon, [], PARIS).toISOString()).toBe('2026-03-29T06:30:00.000Z');
  });

  it('keeps breakfast at 8:30 on the day the clocks go back', () => {
    const noon = date('2026-10-25T11:00:00.000Z');

    expect(usualPlace('breakfast', noon, [], PARIS).toISOString()).toBe('2026-10-25T07:30:00.000Z');
  });
});

describe('placement on another clock', () => {
  const noon = date('2026-09-10T16:00:00Z');
  const NEW_YORK = 'America/New_York';

  it('reads the moment on the person’s clock, not the server’s', () => {
    expect(mealTypeAt(noon, NEW_YORK)).toBe('lunch');
    expect(mealTypeAt(noon, 'Europe/Paris')).toBe('dinner');
    expect(mealTypeAt(noon, 'Asia/Tokyo')).toBe('breakfast');
  });

  it('starts the day at the person’s midnight', () => {
    expect(dayStartOf(noon, NEW_YORK).toISOString()).toBe('2026-09-10T04:00:00.000Z');
  });

  it('places a late breakfast at half past eight on their clock', () => {
    expect(usualPlace('breakfast', noon, [], NEW_YORK).toISOString()).toBe('2026-09-10T12:30:00.000Z');
  });

  it('learns the hour they keep on their clock', () => {
    const before = Arr.map(['2026-09-07T11:00:00Z', '2026-09-08T11:00:00Z', '2026-09-09T11:00:00Z'], (instant) =>
      date(instant),
    );

    expect(usualPlace('breakfast', noon, before, NEW_YORK).toISOString()).toBe('2026-09-10T11:00:00.000Z');
  });

  it('keeps the half hour of a zone that has one', () => {
    const before = Arr.map(['2026-09-07T03:00:00Z', '2026-09-08T03:00:00Z', '2026-09-09T03:00:00Z'], (instant) =>
      date(instant),
    );

    expect(usualPlace('breakfast', date('2026-09-10T07:00:00Z'), before, 'Asia/Kolkata').toISOString()).toBe(
      '2026-09-10T03:00:00.000Z',
    );
  });
});
